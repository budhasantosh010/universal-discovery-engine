import type {
  NormalizedDiscoveryResultV2,
  SearchResultsArtifactV2,
} from "../../contracts/index.js";
import type { ExtractionConfiguration } from "../config/index.js";
import {
  CrawlFrontierArtifactV1Schema,
  canonicalDigest,
  deterministicArtifactId,
  deterministicFrontierItemId,
  sha256Hex,
  type CrawlFrontierArtifactV1,
  type CrawlFrontierItemV1,
} from "../contracts/index.js";
import { ExtractionError } from "../fetch/extraction-error.js";
import { canonicalizePublicUrl, publicUrlHostname } from "../security/url-canonicalizer.js";
import {
  BLOCKED_PATH_EXTENSIONS,
  MANUAL_ONLY_HOSTS,
  STRUCTURED_DOCUMENT_PATH_EXTENSIONS,
} from "./frontier-policy.js";
import { scoreFrontierCandidate } from "./frontier-scorer.js";

function emptyComponents(): CrawlFrontierItemV1["priorityComponents"] {
  return {
    queryMatch: 0,
    sourceCredibility: 0,
    freshness: 0,
    entitySpecificity: 0,
    signalStrength: 0,
    novelty: 0,
    extractionCostPenalty: 0,
    platformRiskPenalty: 0,
    duplicationPenalty: 0,
  };
}

function fallbackItemId(requestId: string, result: NormalizedDiscoveryResultV2): string {
  return `frontier_${sha256Hex(`${requestId}\n${result.id}\n${result.url}`)}`;
}

function blockedExtension(url: URL, allowStructuredDocuments: boolean): boolean {
  const path = url.pathname.toLowerCase();
  const matched = BLOCKED_PATH_EXTENSIONS.find((extension) => path.endsWith(extension));
  if (matched === undefined) return false;
  return !(allowStructuredDocuments && STRUCTURED_DOCUMENT_PATH_EXTENSIONS.has(matched));
}

function blockedCandidate(
  requestId: string,
  result: NormalizedDiscoveryResultV2,
  code: string,
): CrawlFrontierItemV1 {
  return {
    frontierItemId: fallbackItemId(requestId, result),
    sourceResultId: result.id,
    originalUrl: result.url,
    sourceZone: result.sourceZone,
    signalIntent: result.signalIntent,
    searchMethod: result.searchMethod,
    priority: 0,
    priorityComponents: emptyComponents(),
    selectionReasons: ["The URL was not eligible for basic public HTML extraction."],
    depth: 0,
    status: "blocked",
    skipOrBlockCode: code,
    riskLevel: "high",
    discoveredAt: result.discoveredAt,
  };
}

export function buildCrawlFrontier(
  searchResults: SearchResultsArtifactV2,
  configuration: ExtractionConfiguration,
  now: Date = new Date(),
  options: { allowStructuredDocuments?: boolean } = {},
): CrawlFrontierArtifactV1 {
  if (configuration.mode !== "selected_public_pages") {
    throw new ExtractionError(
      "FRONTIER_CONFIGURATION_INVALID",
      "The crawl frontier requires selected_public_pages mode.",
    );
  }
  const seenCanonical = new Set<string>();
  const seenDomains = new Set<string>();
  const seenTitleDomainKeys = new Set<string>();
  const items: CrawlFrontierItemV1[] = [];

  for (const result of searchResults.results) {
    let canonicalUrl: string;
    try {
      canonicalUrl = canonicalizePublicUrl(result.url);
    } catch (error) {
      items.push(
        blockedCandidate(
          searchResults.requestId,
          result,
          error instanceof ExtractionError ? error.code : "URL_INVALID",
        ),
      );
      continue;
    }
    const url = new URL(canonicalUrl);
    const domain = publicUrlHostname(canonicalUrl);
    if (blockedExtension(url, options.allowStructuredDocuments === true)) {
      items.push({
        ...blockedCandidate(searchResults.requestId, result, "EXTRACTION_CONTENT_TYPE_UNSUPPORTED"),
        frontierItemId: deterministicFrontierItemId(
          searchResults.requestId,
          result.id,
          canonicalUrl,
        ),
        canonicalUrl,
        domain,
      });
      continue;
    }
    if (MANUAL_ONLY_HOSTS.has(domain)) {
      items.push({
        frontierItemId: deterministicFrontierItemId(
          searchResults.requestId,
          result.id,
          canonicalUrl,
        ),
        sourceResultId: result.id,
        originalUrl: result.url,
        canonicalUrl,
        domain,
        sourceZone: result.sourceZone,
        signalIntent: result.signalIntent,
        searchMethod: result.searchMethod,
        priority: 0,
        priorityComponents: emptyComponents(),
        selectionReasons: [
          "This source requires manual review and is outside the basic public extractor.",
        ],
        depth: 0,
        status: "manual_required",
        skipOrBlockCode: "MANUAL_REVIEW_REQUIRED",
        riskLevel: "high",
        discoveredAt: result.discoveredAt,
      });
      continue;
    }
    const duplicateCanonicalUrl = seenCanonical.has(canonicalUrl);
    const scored = scoreFrontierCandidate(result, canonicalUrl, {
      now,
      seenDomains,
      seenTitleDomainKeys,
      duplicateCanonicalUrl,
    });
    const titleDomainKey = `${domain}:${result.title.toLowerCase().replace(/\s+/gu, " ").trim()}`;
    items.push({
      frontierItemId: deterministicFrontierItemId(searchResults.requestId, result.id, canonicalUrl),
      sourceResultId: result.id,
      originalUrl: result.url,
      canonicalUrl,
      domain,
      sourceZone: result.sourceZone,
      signalIntent: result.signalIntent,
      searchMethod: result.searchMethod,
      ...scored,
      depth: 0,
      status: duplicateCanonicalUrl ? "skipped" : "selected",
      ...(duplicateCanonicalUrl ? { skipOrBlockCode: "DUPLICATE_CANONICAL_URL" } : {}),
      discoveredAt: result.discoveredAt,
    });
    seenCanonical.add(canonicalUrl);
    seenDomains.add(domain);
    seenTitleDomainKeys.add(titleDomainKey);
  }

  const eligible = items.filter((item) => item.status === "selected");
  eligible.sort((left, right) => {
    const leftCredibility = left.priorityComponents.sourceCredibility;
    const rightCredibility = right.priorityComponents.sourceCredibility;
    const leftRelevance = left.priorityComponents.queryMatch;
    const rightRelevance = right.priorityComponents.queryMatch;
    const leftDate = Date.parse(left.discoveredAt);
    const rightDate = Date.parse(right.discoveredAt);
    return (
      right.priority - left.priority ||
      rightCredibility - leftCredibility ||
      rightRelevance - leftRelevance ||
      rightDate - leftDate ||
      (left.canonicalUrl ?? left.originalUrl).localeCompare(right.canonicalUrl ?? right.originalUrl)
    );
  });

  const selectedIds = new Set<string>();
  const queryCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const resultById = new Map(searchResults.results.map((result) => [result.id, result]));
  for (const item of eligible) {
    const result = resultById.get(item.sourceResultId);
    const queryId = result?.queryId ?? "unknown";
    const domain = item.domain ?? "unknown";
    let code: string | undefined;
    if (item.priority < configuration.minimumPriority) code = "FRONTIER_MINIMUM_PRIORITY";
    else if ((queryCounts.get(queryId) ?? 0) >= configuration.maximumUrlsPerQuery)
      code = "FRONTIER_QUERY_CAP";
    else if ((domainCounts.get(domain) ?? 0) >= configuration.maximumUrlsPerDomain)
      code = "FRONTIER_DOMAIN_CAP";
    else if (selectedIds.size >= configuration.maximumUrls) code = "FRONTIER_TOTAL_CAP";
    if (code !== undefined) {
      item.status = "skipped";
      item.skipOrBlockCode = code;
      item.selectionReasons.push(`Skipped by ${code}.`);
      continue;
    }
    selectedIds.add(item.frontierItemId);
    queryCounts.set(queryId, (queryCounts.get(queryId) ?? 0) + 1);
    domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
    item.selectionReasons.push("Selected within total, per-query, and per-domain limits.");
  }

  const ordered = [...items].sort((left, right) => {
    const leftSelected = selectedIds.has(left.frontierItemId) ? 0 : 1;
    const rightSelected = selectedIds.has(right.frontierItemId) ? 0 : 1;
    return (
      leftSelected - rightSelected ||
      right.priority - left.priority ||
      left.frontierItemId.localeCompare(right.frontierItemId)
    );
  });
  const withoutArtifactId = {
    schemaVersion: "1.0" as const,
    artifactKind: "crawl_frontier.v1" as const,
    requestId: searchResults.requestId,
    searchResultsDigest: canonicalDigest(searchResults),
    extractionMode: "selected_public_pages" as const,
    selectionPolicy: {
      maximumUrls: configuration.maximumUrls,
      maximumUrlsPerQuery: configuration.maximumUrlsPerQuery,
      maximumUrlsPerDomain: configuration.maximumUrlsPerDomain,
      minimumPriority: configuration.minimumPriority,
      maximumDepth: 0 as const,
    },
    summary: {
      candidatesEvaluated: ordered.length,
      eligibleCandidates: ordered.filter(
        (item) => item.status !== "blocked" && item.status !== "manual_required",
      ).length,
      selected: ordered.filter((item) => item.status === "selected").length,
      skipped: ordered.filter(
        (item) => item.status === "skipped" || item.status === "manual_required",
      ).length,
      blocked: ordered.filter((item) => item.status === "blocked").length,
    },
    items: ordered,
    warnings: [
      "Frontier priorities are deterministic heuristics, not buyer-intent predictions.",
      "Only depth-zero public URLs are eligible; no outbound links are followed.",
    ],
  };
  return CrawlFrontierArtifactV1Schema.parse({
    ...withoutArtifactId,
    artifactId: deterministicArtifactId(
      searchResults.requestId,
      "crawl_frontier.v1",
      withoutArtifactId,
    ),
  });
}
