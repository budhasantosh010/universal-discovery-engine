import { parse as parseHtml } from "node-html-parser";
import type { PublicHttpFetcher } from "../../../extraction/fetch/public-http-fetcher.js";
import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import { registrableDomain } from "../../hiring/discovery/official-domain-validator.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type {
  SpecializedFindingV1,
  SpecializedSourceContextArtifactV1,
} from "../../contracts/specialized.js";
import { deterministicSpecializedFindingId } from "../../contracts/specialized-identity.js";

export interface SpecializedProviderSearchResult {
  url: string;
  title: string;
  snippet?: string;
  publishedAt?: string;
  authorOrCompany?: string;
}

export type SpecializedProviderSearch = (
  query: string,
  maximumResults: number,
  signal?: AbortSignal,
) => Promise<SpecializedProviderSearchResult[]>;

export class TechmemeAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "TechmemeAdapterError";
  }
}

function techmemeDate(url: string): string | undefined {
  try {
    const pathname = new URL(url).pathname;
    const match = /^\/(\d{2})(\d{2})(\d{2})\/h(\d{2})(\d{2})(?:\/|$)/u.exec(pathname);
    if (match === null) return undefined;
    const parts = match.slice(1, 6);
    if (parts.length !== 5) return undefined;
    const [year, month, day, hour, minute] = parts as [string, string, string, string, string];
    const value = `20${year}-${month}-${day}T${hour}:${minute}:00.000Z`;
    return Number.isNaN(Date.parse(value)) ? undefined : value;
  } catch {
    return undefined;
  }
}

function queryFor(context: SpecializedSourceContextArtifactV1): string {
  const terms = [
    ...context.entityHints.map((entry) => entry.name),
    ...context.industries.map((entry) => entry.label),
    ...context.desiredSignals.flatMap((entry) => entry.concepts.slice(0, 3)),
  ]
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 500);
  return `site:techmeme.com ${terms}`.trim();
}

function relevance(value: string, context: SpecializedSourceContextArtifactV1): number {
  const source = new Set(value.toLowerCase().match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? []);
  const target = [
    ...new Set(
      [
        ...context.entityHints.map((entry) => entry.name),
        ...context.industries.map((entry) => entry.label),
        ...context.desiredSignals.flatMap((entry) => entry.concepts),
      ]
        .join(" ")
        .toLowerCase()
        .match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? [],
    ),
  ];
  let matches = 0;
  for (const token of target) if (source.has(token)) matches += 1;
  return Math.max(0.2, Math.min(1, matches / Math.max(3, Math.min(10, target.length))));
}

function dateAllowed(
  date: string | undefined,
  temporal?: { startDate?: string; endDate?: string },
): boolean {
  if (date === undefined || temporal === undefined) return true;
  const time = Date.parse(date);
  return (
    (temporal.startDate === undefined || time >= Date.parse(temporal.startDate)) &&
    (temporal.endDate === undefined || time <= Date.parse(temporal.endDate))
  );
}

function relatedUrls(html: string, baseUrl: string): string[] {
  const root = parseHtml(html, { lowerCaseTagName: true, comment: false });
  const urls: string[] = [];
  for (const anchor of root.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href");
    if (href === undefined) continue;
    try {
      const url = new URL(href, baseUrl);
      if (!["http:", "https:"].includes(url.protocol)) continue;
      if (registrableDomain(url.toString()) === "techmeme.com") continue;
      urls.push(url.toString());
      if (urls.length >= 50) break;
    } catch {
      // Invalid/untrusted links are discarded rather than followed.
    }
  }
  return [...new Set(urls)];
}

export class TechmemePublicArchiveAdapter {
  private attempts = 0;
  constructor(
    private readonly configuration: SourceAdapterConfiguration,
    private readonly dependencies: {
      search: SpecializedProviderSearch;
      fetcher: PublicHttpFetcher;
      observedAt?: () => Date;
    },
  ) {}

  get attemptCount(): number {
    return this.attempts;
  }

  async search(input: {
    requestId: string;
    context: SpecializedSourceContextArtifactV1;
    temporal?: { startDate?: string; endDate?: string };
    signal?: AbortSignal;
  }): Promise<SpecializedFindingV1[]> {
    if (!this.configuration.specialized.techmemeEnabled) return [];
    this.attempts += 1;
    let results: SpecializedProviderSearchResult[];
    try {
      results = await this.dependencies.search(queryFor(input.context), 10, input.signal);
    } catch {
      throw new TechmemeAdapterError(
        "TECHMEME_SEARCH_FAILED",
        "The bounded public Techmeme discovery search failed.",
      );
    }
    const techmeme = results.filter((result) => {
      try {
        return registrableDomain(canonicalizePublicUrl(result.url)) === "techmeme.com";
      } catch {
        return false;
      }
    });
    const observedAt = (this.dependencies.observedAt?.() ?? new Date()).toISOString();
    const findings: SpecializedFindingV1[] = [];
    for (const result of techmeme.slice(0, 10)) {
      let url: string;
      try {
        url = canonicalizePublicUrl(result.url);
      } catch {
        continue;
      }
      const publishedAt = result.publishedAt ?? techmemeDate(url);
      if (!dateAllowed(publishedAt, input.temporal)) continue;
      let related: string[] = [];
      let fetchLimitation: string | undefined;
      try {
        const fetched = await this.dependencies.fetcher.fetch(url, input.signal);
        related = relatedUrls(new TextDecoder().decode(fetched.body), fetched.finalUrl);
      } catch (error) {
        fetchLimitation = `Techmeme archive page enrichment failed; search-result evidence was retained as degraded fallback: ${error instanceof Error ? error.message.slice(0, 240) : "unknown failure"}`;
      }
      const title = result.title.trim().slice(0, 10_000);
      if (title.length === 0) continue;
      const summary = result.snippet
        ?.trim()
        .slice(0, this.configuration.specialized.maximumSummaryCharacters);
      findings.push({
        findingId: deterministicSpecializedFindingId({
          requestId: input.requestId,
          sourceDomain: "techmeme.com",
          url,
          title,
        }),
        sourceId: "techmeme",
        sourceDomain: "techmeme.com",
        sourceType: "specialist_news_aggregator",
        authorityClass: "specialist_secondary",
        route: "dedicated_adapter",
        findingType: "technology_news_cluster",
        title,
        ...(summary === undefined || summary.length === 0 ? {} : { summary }),
        url,
        ...(publishedAt === undefined ? {} : { publishedAt }),
        organizationNames:
          result.authorOrCompany === undefined ? [] : [result.authorOrCompany.slice(0, 1_000)],
        categories: ["technology_news"],
        relatedUrls: related,
        relevance: relevance(`${title} ${summary ?? ""}`, input.context),
        sourceConfidence: fetchLimitation === undefined ? 0.8 : 0.62,
        trustClassification: "untrusted_public_content",
        provenance: [
          {
            sourceMethod:
              fetchLimitation === undefined
                ? "techmeme_public_archive"
                : "techmeme_site_search_fallback",
            observedAt,
          },
        ],
        limitations: [
          "A Techmeme cluster is counted once even when it links to multiple outlets; related outlets are lineage, not automatically independent signals.",
          ...(publishedAt === undefined
            ? ["Techmeme item date was unavailable and temporal confidence is reduced."]
            : []),
          ...(fetchLimitation === undefined ? [] : [fetchLimitation]),
        ],
      });
    }
    return findings;
  }
}
