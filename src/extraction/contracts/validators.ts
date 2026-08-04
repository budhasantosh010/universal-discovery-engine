import { isIP } from "node:net";
import type { SearchResultsArtifactV2 } from "../../contracts/index.js";
import { assertPublicIpAddress } from "../security/ip-range-policy.js";
import { canonicalizePublicUrl, hostnameIsBlocked } from "../security/url-canonicalizer.js";
import { canonicalDigest, sha256Hex } from "./artifact-identity.js";
import {
  CrawlFrontierArtifactV1Schema,
  type CrawlFrontierArtifactV1,
} from "./crawl-frontier-v1.js";
import {
  ExtractedContentArtifactV1Schema,
  type ExtractedContentArtifactV1,
} from "./extracted-content-v1.js";
import {
  ExtractionRunTelemetryV1Schema,
  type ExtractionRunTelemetryV1,
} from "./extraction-run-telemetry-v1.js";

export class ExtractionArtifactValidationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ExtractionArtifactValidationError";
  }
}

function fail(code: string, message: string): never {
  throw new ExtractionArtifactValidationError(code, message);
}

function assertSafeArtifactUrl(value: string): string {
  let canonical: string;
  try {
    canonical = canonicalizePublicUrl(value);
  } catch {
    return fail(
      "EXTRACTION_PRIVATE_URL_REJECTED",
      "An extraction artifact contains an unsafe URL.",
    );
  }
  const hostname = new URL(canonical).hostname.replace(/^\[|\]$/gu, "");
  if (hostnameIsBlocked(hostname)) {
    return fail(
      "EXTRACTION_PRIVATE_URL_REJECTED",
      "An extraction artifact contains a blocked hostname.",
    );
  }
  if (isIP(hostname) !== 0) {
    try {
      assertPublicIpAddress(hostname);
    } catch {
      return fail(
        "EXTRACTION_PRIVATE_URL_REJECTED",
        "An extraction artifact contains a private IP URL.",
      );
    }
  }
  return canonical;
}

export interface ValidatedExtractionArtifactSet {
  frontier: CrawlFrontierArtifactV1;
  extractedContent: ExtractedContentArtifactV1;
  telemetry: ExtractionRunTelemetryV1;
}

export function validateExtractionArtifactSet(
  searchResults: SearchResultsArtifactV2,
  frontierInput: unknown,
  extractedContentInput: unknown,
  telemetryInput: unknown,
): ValidatedExtractionArtifactSet {
  let frontier: CrawlFrontierArtifactV1;
  let extractedContent: ExtractedContentArtifactV1;
  let telemetry: ExtractionRunTelemetryV1;
  try {
    frontier = CrawlFrontierArtifactV1Schema.parse(frontierInput);
  } catch {
    return fail("FRONTIER_INPUT_INVALID", "The crawl frontier does not match crawl_frontier.v1.");
  }
  try {
    extractedContent = ExtractedContentArtifactV1Schema.parse(extractedContentInput);
  } catch {
    return fail(
      "EXTRACTED_CONTENT_INVALID",
      "The extracted content does not match extracted_content.v1.",
    );
  }
  try {
    telemetry = ExtractionRunTelemetryV1Schema.parse(telemetryInput);
  } catch {
    return fail(
      "EXTRACTION_TELEMETRY_INVALID",
      "The extraction telemetry does not match extraction_run_telemetry.v1.",
    );
  }

  const requestIds = new Set([
    searchResults.requestId,
    frontier.requestId,
    extractedContent.requestId,
    telemetry.requestId,
  ]);
  if (requestIds.size !== 1) {
    return fail("EXTRACTED_CONTENT_MISMATCH", "Extraction artifact request IDs do not match.");
  }
  const searchDigest = canonicalDigest(searchResults);
  if (
    frontier.searchResultsDigest !== searchDigest ||
    extractedContent.searchResultsDigest !== searchDigest
  ) {
    return fail(
      "FRONTIER_SEARCH_RESULTS_DIGEST_MISMATCH",
      "The extraction artifacts do not reference the exact search_results.v2 input.",
    );
  }
  if (
    extractedContent.frontierArtifactId !== frontier.artifactId ||
    telemetry.frontierArtifactId !== frontier.artifactId
  ) {
    return fail("CRAWL_FRONTIER_MISMATCH", "Frontier artifact references do not match.");
  }
  if (extractedContent.frontierDigest !== canonicalDigest(frontier)) {
    return fail("CRAWL_FRONTIER_MISMATCH", "The extracted-content frontier digest does not match.");
  }
  if (telemetry.extractedContentArtifactId !== extractedContent.artifactId) {
    return fail(
      "EXTRACTION_TELEMETRY_MISMATCH",
      "Telemetry references the wrong extracted artifact.",
    );
  }
  if (
    new Set([frontier.artifactId, extractedContent.artifactId, telemetry.artifactId]).size !== 3
  ) {
    return fail("EXTRACTED_CONTENT_MISMATCH", "Companion artifact IDs must be unique.");
  }

  const searchById = new Map(searchResults.results.map((result) => [result.id, result]));
  const frontierById = new Map(frontier.items.map((item) => [item.frontierItemId, item]));
  for (const item of frontier.items) {
    const source = searchById.get(item.sourceResultId);
    if (source === undefined) {
      return fail(
        "FRONTIER_RESULT_ID_MISSING",
        "A frontier item references an unknown search result.",
      );
    }
    if (item.canonicalUrl !== undefined) assertSafeArtifactUrl(item.canonicalUrl);
  }

  const selectedItems = frontier.items.filter((item) => item.status === "selected");
  if (selectedItems.length > frontier.selectionPolicy.maximumUrls) {
    return fail("FRONTIER_CONFIGURATION_INVALID", "The frontier exceeds its total URL cap.");
  }
  const selectedPerDomain = new Map<string, number>();
  const selectedPerQuery = new Map<string, number>();
  for (const item of selectedItems) {
    const source = searchById.get(item.sourceResultId);
    if (source === undefined) continue;
    const domain = item.domain ?? "unknown";
    selectedPerDomain.set(domain, (selectedPerDomain.get(domain) ?? 0) + 1);
    selectedPerQuery.set(source.queryId, (selectedPerQuery.get(source.queryId) ?? 0) + 1);
  }
  if (
    [...selectedPerDomain.values()].some(
      (count) => count > frontier.selectionPolicy.maximumUrlsPerDomain,
    ) ||
    [...selectedPerQuery.values()].some(
      (count) => count > frontier.selectionPolicy.maximumUrlsPerQuery,
    )
  ) {
    return fail("FRONTIER_CONFIGURATION_INVALID", "The frontier exceeds a query or domain cap.");
  }

  for (const item of extractedContent.items) {
    if (!searchById.has(item.sourceResultId)) {
      return fail(
        "EXTRACTED_CONTENT_MISMATCH",
        "An extraction item references an unknown search result.",
      );
    }
    const frontierItem = frontierById.get(item.frontierItemId);
    if (frontierItem === undefined) {
      return fail(
        "EXTRACTED_CONTENT_MISMATCH",
        "An extraction item references an unknown frontier item.",
      );
    }
    const requested = assertSafeArtifactUrl(item.requestedUrl);
    if (frontierItem.canonicalUrl === undefined || requested !== frontierItem.canonicalUrl) {
      return fail(
        "EXTRACTED_CONTENT_MISMATCH",
        "An extraction requested URL does not match its frontier item.",
      );
    }
    if (item.finalUrl !== undefined) assertSafeArtifactUrl(item.finalUrl);
    if (item.canonicalUrl !== undefined) assertSafeArtifactUrl(item.canonicalUrl);
    if (item.text !== undefined && sha256Hex(item.text.content) !== item.text.contentHash) {
      return fail(
        "EXTRACTION_CONTENT_HASH_MISMATCH",
        "Extracted text does not match its content hash.",
      );
    }
  }

  const telemetryByFrontierId = new Map(
    telemetry.fetches.map((fetch) => [fetch.frontierItemId, fetch]),
  );
  for (const fetch of telemetry.fetches) {
    const frontierItem = frontierById.get(fetch.frontierItemId);
    if (frontierItem === undefined || frontierItem.sourceResultId !== fetch.sourceResultId) {
      return fail(
        "EXTRACTION_TELEMETRY_MISMATCH",
        "Telemetry references an unknown frontier or source item.",
      );
    }
  }
  for (const item of extractedContent.items) {
    if (!telemetryByFrontierId.has(item.frontierItemId)) {
      return fail("EXTRACTION_TELEMETRY_MISMATCH", "An extraction item has no telemetry record.");
    }
  }
  if (
    telemetry.frontier.evaluated !== frontier.summary.candidatesEvaluated ||
    telemetry.frontier.selected !== frontier.summary.selected ||
    telemetry.frontier.skipped !== frontier.summary.skipped ||
    telemetry.frontier.blocked !== frontier.summary.blocked
  ) {
    return fail("EXTRACTION_TELEMETRY_MISMATCH", "Telemetry frontier totals do not match.");
  }
  if (
    telemetry.totals.downloadedBytes !== extractedContent.summary.downloadedBytes ||
    telemetry.totals.extractedCharacters !== extractedContent.summary.extractedCharacters
  ) {
    return fail(
      "EXTRACTION_TELEMETRY_MISMATCH",
      "Telemetry usage totals do not match extracted content.",
    );
  }
  return { frontier, extractedContent, telemetry };
}
