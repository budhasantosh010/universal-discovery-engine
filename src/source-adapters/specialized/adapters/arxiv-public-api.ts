import { XMLParser } from "fast-xml-parser";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type {
  SpecializedFindingV1,
  SpecializedSourceContextArtifactV1,
} from "../../contracts/specialized.js";
import { deterministicSpecializedFindingId } from "../../contracts/specialized-identity.js";

export class ArxivAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "ArxivAdapterError";
  }
}

export interface ArxivAdapterDependencies {
  fetchImplementation?: typeof fetch;
  delay?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  observedAt?: () => Date;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  processEntities: false,
  htmlEntities: false,
  trimValues: true,
});

function array<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(value: unknown, maximum = 25_000): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  return normalized.length === 0 ? undefined : normalized.slice(0, maximum);
}

function iso(value: unknown): string | undefined {
  const source = text(value, 100);
  if (source === undefined) return undefined;
  const time = Date.parse(source);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function arxivId(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!["arxiv.org", "export.arxiv.org"].includes(url.hostname.toLowerCase())) return undefined;
    const match = /\/(?:abs|pdf)\/([^/?#]+?)(?:\.pdf)?$/u.exec(url.pathname);
    return match?.[1];
  } catch {
    return undefined;
  }
}

function searchQueryFor(context: SpecializedSourceContextArtifactV1): string {
  const prioritized = [
    ...context.entityHints.map((entry) => entry.name),
    ...context.industries.map((entry) => entry.label),
    ...context.desiredSignals.flatMap((entry) => entry.concepts),
  ];
  const phrases = [
    ...new Set(
      prioritized
        .map((entry) =>
          entry
            .normalize("NFKC")
            .toLowerCase()
            .replace(/[^a-z0-9+._ -]+/gu, " ")
            .replace(/\s+/gu, " ")
            .trim()
            .slice(0, 100),
        )
        .filter((entry) => entry.length >= 3),
    ),
  ].slice(0, 4);
  const bounded = phrases.length > 0 ? phrases : ["technology"];
  return bounded
    .map((phrase) => `all:"${phrase}"`)
    .join(" OR ")
    .slice(0, 500);
}

function relevance(textValue: string, context: SpecializedSourceContextArtifactV1): number {
  const haystack = new Set(textValue.toLowerCase().match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? []);
  const targets = [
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
  for (const token of targets) if (haystack.has(token)) matches += 1;
  return Math.max(0.2, Math.min(1, matches / Math.max(3, Math.min(12, targets.length))));
}

function dateAllowed(
  publishedAt: string | undefined,
  temporal: { startDate?: string; endDate?: string } | undefined,
): boolean {
  if (publishedAt === undefined || temporal === undefined) return true;
  const time = Date.parse(publishedAt);
  return (
    (temporal.startDate === undefined || time >= Date.parse(temporal.startDate)) &&
    (temporal.endDate === undefined || time <= Date.parse(temporal.endDate))
  );
}

export class ArxivPublicApiAdapter {
  private lastRequestAt = 0;
  private readonly cache = new Map<string, SpecializedFindingV1[]>();
  private requests = 0;

  constructor(
    private readonly configuration: SourceAdapterConfiguration,
    private readonly dependencies: ArxivAdapterDependencies = {},
  ) {}

  get requestCount(): number {
    return this.requests;
  }

  async search(input: {
    requestId: string;
    context: SpecializedSourceContextArtifactV1;
    temporal?: { startDate?: string; endDate?: string };
    maximumResults?: number;
    signal?: AbortSignal;
  }): Promise<SpecializedFindingV1[]> {
    if (!this.configuration.specialized.arxivEnabled) return [];
    const maximumResults = Math.min(
      input.maximumResults ?? this.configuration.specialized.arxivMaximumResults,
      this.configuration.specialized.arxivMaximumResults,
      this.configuration.specialized.arxivMaximumTotalResults,
    );
    const searchQuery = searchQueryFor(input.context);
    const url = new URL("https://export.arxiv.org/api/query");
    url.searchParams.set("search_query", searchQuery);
    url.searchParams.set("start", "0");
    url.searchParams.set("max_results", String(maximumResults));
    url.searchParams.set("sortBy", "submittedDate");
    url.searchParams.set("sortOrder", "descending");
    const cacheKey = url.toString();
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) return cached;
    const now = this.dependencies.now ?? Date.now;
    const delay =
      this.dependencies.delay ??
      ((milliseconds: number) =>
        new Promise<void>((resolveDelay) => setTimeout(resolveDelay, milliseconds)));
    const elapsed = now() - this.lastRequestAt;
    if (this.lastRequestAt > 0 && elapsed < this.configuration.specialized.arxivRequestDelayMs) {
      await delay(this.configuration.specialized.arxivRequestDelayMs - elapsed);
    }
    const fetchImplementation = this.dependencies.fetchImplementation ?? fetch;
    const timeoutSignal = AbortSignal.timeout(this.configuration.specialized.requestTimeoutMs);
    const signal =
      input.signal === undefined ? timeoutSignal : AbortSignal.any([input.signal, timeoutSignal]);
    let response: Response;
    try {
      response = await fetchImplementation(url, {
        method: "GET",
        headers: {
          Accept: "application/atom+xml,application/xml;q=0.9",
          "User-Agent":
            "Cluvvi-Universal-Discovery-Engine/0.1 (+public arXiv API; bounded read-only research discovery)",
        },
        redirect: "error",
        signal,
      });
    } catch (error) {
      if (signal.aborted)
        throw new ArxivAdapterError(
          "ARXIV_TIMEOUT",
          "The bounded arXiv API request timed out.",
          true,
        );
      throw new ArxivAdapterError(
        "ARXIV_NETWORK_FAILED",
        `The public arXiv API request failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown network failure"}`,
        true,
      );
    } finally {
      this.lastRequestAt = now();
    }
    this.requests += 1;
    if (response.status === 429)
      throw new ArxivAdapterError(
        "ARXIV_RATE_LIMITED",
        "The arXiv API rate limited the bounded request.",
        true,
      );
    if (!response.ok)
      throw new ArxivAdapterError(
        "ARXIV_API_FAILED",
        `The arXiv API returned HTTP ${String(response.status)}.`,
      );
    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (contentLength > this.configuration.specialized.maximumResponseBytes)
      throw new ArxivAdapterError(
        "ARXIV_RESPONSE_TOO_LARGE",
        "The arXiv API response exceeded the configured response limit.",
      );
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > this.configuration.specialized.maximumResponseBytes)
      throw new ArxivAdapterError(
        "ARXIV_RESPONSE_TOO_LARGE",
        "The arXiv API response exceeded the configured response limit.",
      );
    const xml = new TextDecoder().decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/iu.test(xml))
      throw new ArxivAdapterError(
        "ARXIV_XML_INVALID",
        "The arXiv response contained a prohibited DTD/entity declaration.",
      );
    let document: Record<string, unknown>;
    try {
      const parsed = parser.parse(xml) as unknown;
      const parsedObject = object(parsed);
      if (parsedObject === undefined) throw new Error("not an object");
      document = parsedObject;
    } catch {
      throw new ArxivAdapterError(
        "ARXIV_XML_INVALID",
        "The arXiv Atom response could not be parsed safely.",
      );
    }
    const feed = object(document.feed);
    if (feed === undefined)
      throw new ArxivAdapterError(
        "ARXIV_SCHEMA_DRIFT",
        "The arXiv Atom response did not contain a feed object.",
      );
    const entries = array(feed.entry)
      .map(object)
      .filter((entry): entry is Record<string, unknown> => entry !== undefined);
    const observedAt = (this.dependencies.observedAt?.() ?? new Date()).toISOString();
    const findings: SpecializedFindingV1[] = [];
    for (const entry of entries) {
      const idUrl = text(entry.id, 2_000);
      const title = text(entry.title, 10_000);
      if (idUrl === undefined || title === undefined) continue;
      const nativeId = arxivId(idUrl);
      if (nativeId === undefined) continue;
      const publishedAt = iso(entry.published);
      const updatedAt = iso(entry.updated);
      if (!dateAllowed(publishedAt, input.temporal)) continue;
      const authors = array(entry.author)
        .map(object)
        .map((author) => text(author?.name, 1_000))
        .filter((name): name is string => name !== undefined)
        .slice(0, 100);
      const categories = array(entry.category)
        .map(object)
        .map((category) => text(category?.["@_term"], 200))
        .filter((category): category is string => category !== undefined)
        .slice(0, 100);
      const links = array(entry.link)
        .map(object)
        .filter((link): link is Record<string, unknown> => link !== undefined);
      const abstractUrl = links.find((link) => text(link["@_rel"], 50) === "alternate")?.["@_href"];
      const pdfUrl = links.find((link) => text(link["@_title"], 50)?.toLowerCase() === "pdf")?.[
        "@_href"
      ];
      const canonicalUrl =
        typeof abstractUrl === "string" ? abstractUrl : `https://arxiv.org/abs/${nativeId}`;
      const summary = text(entry.summary, this.configuration.specialized.maximumSummaryCharacters);
      const doi = text(entry.doi, 500);
      const journalRef = text(entry.journal_ref, 2_000);
      const findingText = `${title} ${summary ?? ""} ${categories.join(" ")}`;
      findings.push({
        findingId: deterministicSpecializedFindingId({
          requestId: input.requestId,
          sourceDomain: "arxiv.org",
          sourceNativeId: nativeId,
          url: canonicalUrl,
          title,
        }),
        sourceId: "arxiv",
        sourceDomain: "arxiv.org",
        sourceType: "research_database",
        authorityClass: "specialist_secondary",
        route: "dedicated_adapter",
        findingType: "research_paper",
        sourceNativeId: nativeId,
        title,
        ...(summary === undefined ? {} : { summary }),
        url: canonicalUrl,
        ...(publishedAt === undefined ? {} : { publishedAt }),
        ...(updatedAt === undefined ? {} : { updatedAt }),
        organizationNames: authors,
        categories,
        relatedUrls: links
          .map((link) => text(link["@_href"], 2_000))
          .filter((value): value is string => value !== undefined && /^https?:\/\//u.test(value))
          .slice(0, 50),
        ...(doi === undefined ? {} : { doi }),
        ...(typeof pdfUrl !== "string" || !/^https?:\/\//u.test(pdfUrl) ? {} : { pdfUrl }),
        relevance: relevance(findingText, input.context),
        sourceConfidence: 0.88,
        trustClassification: "untrusted_public_content",
        provenance: [{ sourceMethod: "arxiv_public_api", observedAt }],
        limitations: [
          "arXiv metadata is public research evidence; one paper does not establish market demand, adoption, buyer intent, or universal scientific agreement.",
          ...(journalRef === undefined
            ? []
            : [`Journal reference reported by arXiv metadata: ${journalRef.slice(0, 500)}`]),
        ],
      });
    }
    this.cache.set(cacheKey, findings);
    return findings;
  }
}
