import type { PublicHttpFetcher } from "../../../extraction/fetch/public-http-fetcher.js";
import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import { registrableDomain } from "../../hiring/discovery/official-domain-validator.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type {
  SpecializedFindingTypeV1,
  SpecializedFindingV1,
  SpecializedSourceContextArtifactV1,
  SpecializedSourceSelectionV1,
} from "../../contracts/specialized.js";
import { deterministicSpecializedFindingId } from "../../contracts/specialized-identity.js";
import type { SpecializedCandidateProbe } from "../discovery/specialized-candidate-evaluator.js";
import type { SpecializedProviderSearch } from "../adapters/techmeme-public-archive.js";
import { parseSpecializedFeed } from "./specialized-feed-parser.js";
import { probeSpecializedCandidate } from "./specialized-public-fetch.js";

export const GENERIC_SPECIALIZED_EXECUTOR_VERSION = "c1-j5.generic-executor.v1";

export interface GenericSpecializedExecutionCounters {
  genericSiteSearchRequests: number;
  feedRequests: number;
  pageExtractionAttempts: number;
  sourceFailures: number;
}

export interface GenericSpecializedExecutionResult {
  findings: SpecializedFindingV1[];
  counters: GenericSpecializedExecutionCounters;
  warnings: string[];
}

function missionTerms(context: SpecializedSourceContextArtifactV1): string {
  return [
    ...context.entityHints.map((entry) => entry.name),
    ...context.industries.map((entry) => entry.label),
    ...context.desiredSignals.slice(0, 4).map((entry) => entry.signalType.replaceAll("_", " ")),
  ]
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 600);
}

function findingType(selection: SpecializedSourceSelectionV1): SpecializedFindingTypeV1 {
  if (selection.matchedSignals.includes("regulation_change")) return "regulatory_update";
  if (selection.matchedSignals.includes("compliance_guidance")) return "guidance";
  if (selection.matchedSignals.includes("inspection_or_quality"))
    return "inspection_or_quality_record";
  if (selection.matchedSignals.includes("tender")) return "tender_notice";
  if (selection.matchedSignals.includes("procurement_notice")) return "procurement_notice";
  if (selection.matchedSignals.includes("contract_award")) return "contract_award";
  if (selection.matchedSignals.includes("project_award")) return "project_update";
  if (selection.matchedSignals.includes("association_update")) return "association_update";
  if (selection.matchedSignals.includes("standard_change")) return "standard_update";
  if (selection.matchedSignals.includes("conference_activity")) return "conference_event";
  if (selection.matchedSignals.includes("directory_or_registry")) return "directory_record";
  if (selection.matchedSignals.includes("research")) return "research_paper";
  return "industry_article";
}

function dateAllowed(
  date: string | undefined,
  temporal?: { startDate?: string; endDate?: string },
): boolean {
  if (date === undefined || temporal === undefined) return true;
  const time = Date.parse(date);
  if (Number.isNaN(time)) return true;
  return (
    (temporal.startDate === undefined || time >= Date.parse(temporal.startDate)) &&
    (temporal.endDate === undefined || time <= Date.parse(temporal.endDate))
  );
}

function canonicalOnDomain(url: string, domain: string): string | undefined {
  try {
    const canonical = canonicalizePublicUrl(url);
    return registrableDomain(canonical) === domain ? canonical : undefined;
  } catch {
    return undefined;
  }
}

function findingFromSearch(input: {
  requestId: string;
  selection: SpecializedSourceSelectionV1;
  url: string;
  title: string;
  snippet?: string;
  publishedAt?: string;
  authorOrCompany?: string;
  observedAt: string;
}): SpecializedFindingV1 {
  return {
    findingId: deterministicSpecializedFindingId({
      requestId: input.requestId,
      sourceDomain: input.selection.domain,
      url: input.url,
      title: input.title,
    }),
    ...(input.selection.sourceId === undefined ? {} : { sourceId: input.selection.sourceId }),
    ...(input.selection.candidateId === undefined
      ? {}
      : { candidateId: input.selection.candidateId }),
    sourceDomain: input.selection.domain,
    sourceType: input.selection.sourceType,
    authorityClass: input.selection.authorityClass,
    route: "generic_site_search",
    findingType: findingType(input.selection),
    title: input.title.slice(0, 10_000),
    ...(input.snippet === undefined ? {} : { summary: input.snippet.slice(0, 10_000) }),
    url: input.url,
    ...(input.publishedAt === undefined ? {} : { publishedAt: input.publishedAt }),
    organizationNames:
      input.authorOrCompany === undefined ? [] : [input.authorOrCompany.slice(0, 1_000)],
    categories: input.selection.matchedIndustries,
    relatedUrls: [],
    relevance: Math.max(0.3, Math.min(1, input.selection.score)),
    sourceConfidence: Math.max(0.3, Math.min(0.9, input.selection.score)),
    trustClassification: "untrusted_public_content",
    provenance: [{ sourceMethod: "generic_site_search", observedAt: input.observedAt }],
    limitations: [
      `Result was retained only after exact registrable-domain enforcement by ${GENERIC_SPECIALIZED_EXECUTOR_VERSION}; upstream site: syntax alone is never trusted.`,
    ],
  };
}

export async function executeGenericSpecializedSource(input: {
  requestId: string;
  context: SpecializedSourceContextArtifactV1;
  selection: SpecializedSourceSelectionV1;
  search: SpecializedProviderSearch;
  fetcher: PublicHttpFetcher;
  configuration: SourceAdapterConfiguration;
  candidateProbe?: SpecializedCandidateProbe;
  temporal?: { startDate?: string; endDate?: string };
  observedAt: string;
  signal?: AbortSignal;
  allowRoutes?: Array<"generic_site_search" | "generic_feed" | "generic_page_extraction">;
  trustedFeedUrls?: string[];
  maximumPageExtractions?: number;
}): Promise<GenericSpecializedExecutionResult> {
  const counters: GenericSpecializedExecutionCounters = {
    genericSiteSearchRequests: 0,
    feedRequests: 0,
    pageExtractionAttempts: 0,
    sourceFailures: 0,
  };
  const warnings: string[] = [];
  const findings: SpecializedFindingV1[] = [];
  const pageBudget = Math.max(
    0,
    input.maximumPageExtractions ?? input.configuration.specialized.maximumTotalPages,
  );
  const allow = new Set(
    input.allowRoutes ?? ["generic_site_search", "generic_feed", "generic_page_extraction"],
  );
  const query = `site:${input.selection.domain} ${missionTerms(input.context)}`.trim();
  let domainResults: Awaited<ReturnType<SpecializedProviderSearch>> = [];
  if (allow.has("generic_site_search")) {
    for (
      let index = 0;
      index < input.configuration.specialized.maximumSiteQueriesPerSource;
      index += 1
    ) {
      counters.genericSiteSearchRequests += 1;
      try {
        const suffix =
          index === 0
            ? ""
            : ` ${input.context.desiredSignals[index]?.signalType.replaceAll("_", " ") ?? "industry"}`;
        const results = await input.search(`${query}${suffix}`, 10, input.signal);
        for (const result of results) {
          const url = canonicalOnDomain(result.url, input.selection.domain);
          if (url === undefined || !dateAllowed(result.publishedAt, input.temporal)) continue;
          domainResults.push({ ...result, url });
        }
      } catch (error) {
        counters.sourceFailures += 1;
        warnings.push(
          `Generic site search failed safely for ${input.selection.domain}: ${error instanceof Error ? error.message.slice(0, 250) : "unknown failure"}`,
        );
      }
    }
    const seen = new Set<string>();
    domainResults = domainResults.filter((result) => {
      if (seen.has(result.url)) return false;
      seen.add(result.url);
      return true;
    });
    for (const result of domainResults) {
      findings.push(
        findingFromSearch({
          requestId: input.requestId,
          selection: input.selection,
          url: result.url,
          title: result.title,
          ...(result.snippet === undefined ? {} : { snippet: result.snippet }),
          ...(result.publishedAt === undefined ? {} : { publishedAt: result.publishedAt }),
          ...(result.authorOrCompany === undefined
            ? {}
            : { authorOrCompany: result.authorOrCompany }),
          observedAt: input.observedAt,
        }),
      );
    }
  }

  let probe = input.candidateProbe;
  if (
    probe === undefined &&
    allow.has("generic_page_extraction") &&
    counters.pageExtractionAttempts < pageBudget
  ) {
    const probeUrl = domainResults[0]?.url ?? `https://${input.selection.domain}/`;
    counters.pageExtractionAttempts += 1;
    probe = await probeSpecializedCandidate({
      fetcher: input.fetcher,
      url: probeUrl,
      maximumBytes: input.configuration.specialized.maximumResponseBytes,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (!probe.accessible) counters.sourceFailures += 1;
  }

  const trustedFeedUrls = [
    ...(input.trustedFeedUrls ?? []),
    ...(input.selection.selectedRoute.route === "generic_feed"
      ? [input.selection.selectedRoute.feedUrl]
      : []),
  ]
    .filter((feedUrl) => canonicalOnDomain(feedUrl, input.selection.domain) !== undefined)
    .filter((feedUrl, index, values) => values.indexOf(feedUrl) === index)
    .slice(0, 2);
  if (allow.has("generic_feed")) {
    for (const feedUrl of trustedFeedUrls) {
      counters.feedRequests += 1;
      try {
        const fetched = await input.fetcher.fetchResource(
          feedUrl,
          {
            maximumBytes: Math.min(input.configuration.specialized.maximumResponseBytes, 2_097_152),
            accept: "application/atom+xml,application/rss+xml,application/xml,text/xml;q=0.9",
          },
          input.signal,
        );
        const xml = new TextDecoder().decode(fetched.body);
        findings.push(
          ...parseSpecializedFeed({
            requestId: input.requestId,
            xml,
            feedUrl: fetched.finalUrl,
            selection: input.selection,
            maximumItems: input.configuration.specialized.maximumFeedItemsPerSource,
            maximumSummaryCharacters: input.configuration.specialized.maximumSummaryCharacters,
            observedAt: input.observedAt,
            ...(input.temporal === undefined ? {} : { temporal: input.temporal }),
          }),
        );
      } catch (error) {
        counters.sourceFailures += 1;
        warnings.push(
          `Generic feed failed safely for ${input.selection.domain}: ${error instanceof Error ? error.message.slice(0, 250) : "unknown failure"}`,
        );
      }
    }
  }

  if (allow.has("generic_page_extraction") && counters.pageExtractionAttempts < pageBudget) {
    const remainingPages = Math.max(0, pageBudget - counters.pageExtractionAttempts);
    const pages = domainResults.slice(
      0,
      Math.min(input.configuration.specialized.maximumPagesPerSource, remainingPages),
    );
    for (const result of pages) {
      counters.pageExtractionAttempts += 1;
      try {
        const pageProbe = await probeSpecializedCandidate({
          fetcher: input.fetcher,
          url: result.url,
          maximumBytes: input.configuration.specialized.maximumResponseBytes,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        });
        if (!pageProbe.accessible) {
          counters.sourceFailures += 1;
          continue;
        }
        const summary = pageProbe.description ?? pageProbe.textExcerpt ?? result.snippet;
        if (summary === undefined || summary.trim().length === 0) continue;
        const title = pageProbe.title ?? result.title;
        const pageFinding: SpecializedFindingV1 = {
          findingId: deterministicSpecializedFindingId({
            requestId: input.requestId,
            sourceDomain: input.selection.domain,
            url: pageProbe.url,
            title,
          }),
          ...(input.selection.sourceId === undefined ? {} : { sourceId: input.selection.sourceId }),
          ...(input.selection.candidateId === undefined
            ? {}
            : { candidateId: input.selection.candidateId }),
          sourceDomain: input.selection.domain,
          sourceType: input.selection.sourceType,
          authorityClass: input.selection.authorityClass,
          route: "generic_page_extraction",
          findingType: findingType(input.selection),
          title: title.slice(0, 10_000),
          summary: summary.slice(0, input.configuration.specialized.maximumSummaryCharacters),
          url: pageProbe.url,
          ...(result.publishedAt === undefined ? {} : { publishedAt: result.publishedAt }),
          organizationNames:
            pageProbe.organizationName === undefined ? [] : [pageProbe.organizationName],
          categories: input.selection.matchedIndustries,
          relatedUrls: [],
          relevance: Math.max(0.3, Math.min(1, input.selection.score)),
          sourceConfidence: Math.max(0.3, Math.min(0.92, input.selection.score + 0.05)),
          trustClassification: "untrusted_public_content",
          provenance: [{ sourceMethod: "generic_page_extraction", observedAt: input.observedAt }],
          limitations: [
            "Page content was fetched only through the existing SSRF-safe, robots-aware bounded public extraction path and parsed inertly.",
          ],
        };
        findings.push(pageFinding);
      } catch (error) {
        counters.sourceFailures += 1;
        warnings.push(
          `Generic page extraction failed safely for ${input.selection.domain}: ${error instanceof Error ? error.message.slice(0, 250) : "unknown failure"}`,
        );
      }
    }
  }
  const byKey = new Map<string, SpecializedFindingV1>();
  for (const finding of findings) {
    const key =
      finding.doi?.toLowerCase() ??
      finding.sourceNativeId?.toLowerCase() ??
      finding.url.toLowerCase();
    const existing = byKey.get(key);
    if (existing === undefined || finding.sourceConfidence > existing.sourceConfidence)
      byKey.set(key, finding);
  }
  return { findings: [...byKey.values()], counters, warnings };
}
