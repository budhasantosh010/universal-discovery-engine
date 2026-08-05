import type { SearchResultsArtifactV2 } from "../../contracts/index.js";
import type { ExtractionConfiguration } from "../config/index.js";
import {
  ExtractedContentArtifactV1Schema,
  ExtractionRunTelemetryV1Schema,
  canonicalDigest,
  deterministicArtifactId,
  deterministicExtractionItemId,
  validateExtractionArtifactSet,
  type ExtractedContentArtifactV1,
  type ExtractedContentItemV1,
  type ExtractionFetchTelemetryV1,
  type ExtractionRunTelemetryV1,
} from "../contracts/index.js";
import { PublicHttpFetcher, ExtractionError, safeExtractionMessage } from "../fetch/index.js";
import { buildCrawlFrontier } from "../frontier/index.js";
import { BasicPublicHtmlExtractor } from "../html/index.js";
import {
  NodeExtractionDnsResolver,
  NodeSafePublicConnector,
  PublicUrlSafetyValidator,
  publicUrlHostname,
  type ExtractionDnsResolver,
  type SafePublicConnector,
} from "../security/index.js";

export interface ExtractionRunResult {
  frontier: ReturnType<typeof buildCrawlFrontier>;
  extractedContent: ExtractedContentArtifactV1;
  telemetry: ExtractionRunTelemetryV1;
}

export interface ExtractionRunnerDependencies {
  dnsResolver?: ExtractionDnsResolver;
  connector?: SafePublicConnector;
  fetcher?: PublicHttpFetcher;
  extractor?: BasicPublicHtmlExtractor;
  now?: () => Date;
  allowStructuredDocuments?: boolean;
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

function classification(code: string): ExtractedContentItemV1["outcome"] {
  if (code === "MANUAL_REVIEW_REQUIRED" || code === "EXTRACTION_JAVASCRIPT_REQUIRED") {
    return "manual_required";
  }
  if (
    code === "ROBOTS_DISALLOWED" ||
    code === "EXTRACTION_LOGIN_REQUIRED" ||
    code === "EXTRACTION_ACCESS_FORBIDDEN" ||
    code === "EXTRACTION_CHALLENGE_DETECTED" ||
    code === "URL_PRIVATE_NETWORK_BLOCKED" ||
    code === "URL_METADATA_ENDPOINT_BLOCKED" ||
    code === "REDIRECT_TARGET_BLOCKED"
  ) {
    return "blocked";
  }
  return "failed";
}

function itemIdentityContent(item: ExtractedContentItemV1): unknown {
  return { ...item, fetchedAt: undefined };
}

function extractedIdentityContent(
  artifact: Omit<ExtractedContentArtifactV1, "artifactId">,
): unknown {
  return {
    ...artifact,
    items: artifact.items.map(itemIdentityContent),
    summary: { ...artifact.summary, totalRuntimeMs: 0 },
  };
}

function telemetryIdentityContent(artifact: Omit<ExtractionRunTelemetryV1, "artifactId">): unknown {
  return {
    ...artifact,
    startedAt: undefined,
    completedAt: undefined,
    totalRuntimeMs: 0,
    fetches: artifact.fetches.map((fetch) => ({ ...fetch, durationMs: 0 })),
  };
}

export async function runSelectedPublicPageExtraction(
  searchResults: SearchResultsArtifactV2,
  configuration: ExtractionConfiguration,
  dependencies: ExtractionRunnerDependencies = {},
  signal?: AbortSignal,
): Promise<ExtractionRunResult> {
  if (configuration.mode !== "selected_public_pages") {
    throw new ExtractionError(
      "EXTRACTION_MODE_INVALID",
      "The extraction runner requires selected_public_pages mode.",
    );
  }
  const now = dependencies.now ?? (() => new Date());
  const startedDate = now();
  const startedMs = Date.now();
  const frontier = buildCrawlFrontier(searchResults, configuration, startedDate, {
    allowStructuredDocuments: dependencies.allowStructuredDocuments === true,
  });
  const dnsResolver = dependencies.dnsResolver ?? new NodeExtractionDnsResolver();
  const validator = new PublicUrlSafetyValidator(dnsResolver);
  const connector = dependencies.connector ?? new NodeSafePublicConnector();
  const fetcher =
    dependencies.fetcher ?? new PublicHttpFetcher(configuration, validator, connector, now);
  const extractor =
    dependencies.extractor ?? new BasicPublicHtmlExtractor(configuration, validator);
  const items: ExtractedContentItemV1[] = [];
  const fetches: ExtractionFetchTelemetryV1[] = [];
  const warnings = [...frontier.warnings];

  const selected = frontier.items.filter(
    (item): item is typeof item & { canonicalUrl: string; domain: string } =>
      item.status === "selected" && item.canonicalUrl !== undefined && item.domain !== undefined,
  );

  await Promise.all(
    selected.map(async (frontierItem) => {
      const itemStarted = Date.now();
      const extractionItemId = deterministicExtractionItemId(
        searchResults.requestId,
        frontierItem.frontierItemId,
        frontierItem.canonicalUrl,
      );
      try {
        const fetched = await fetcher.fetch(frontierItem.canonicalUrl, signal);
        const page = await extractor.extract(fetched, signal);
        const useful = page.extractionTypes.length > 0;
        const outcome: ExtractedContentItemV1["outcome"] =
          page.text !== undefined && page.extractionTypes.length >= 1
            ? "success"
            : useful
              ? "partial"
              : "failed";
        const item: ExtractedContentItemV1 = {
          extractionItemId,
          sourceResultId: frontierItem.sourceResultId,
          frontierItemId: frontierItem.frontierItemId,
          requestedUrl: frontierItem.canonicalUrl,
          finalUrl: fetched.finalUrl,
          canonicalUrl: fetched.finalUrl,
          outcome,
          trustClassification: "untrusted_public_content",
          fetchedAt: fetched.fetchedAt,
          http: {
            statusCode: fetched.statusCode,
            ...(fetched.contentType === undefined ? {} : { contentType: fetched.contentType }),
            ...(fetched.declaredContentLength === undefined
              ? {}
              : { declaredContentLength: fetched.declaredContentLength }),
            downloadedBytes: fetched.downloadedBytes,
            redirectCount: fetched.redirectCount,
          },
          ...(page.metadata === undefined ? {} : { metadata: page.metadata }),
          ...(page.text === undefined
            ? {}
            : {
                text: {
                  content: page.text.content,
                  characterCount: page.text.characterCount,
                  wordCount: page.text.wordCount,
                  truncated: page.text.truncated,
                  contentHash: page.text.contentHash,
                  extractionMethod: page.text.extractionMethod,
                },
              }),
          ...(page.structuredData === undefined ? {} : { structuredData: page.structuredData }),
          extractionTypes: page.extractionTypes,
          extractorProviderId: "basic_public_html_extractor",
          extractorVersion: configuration.extractorVersion,
          extractionConfidence: page.confidence,
          ...(outcome === "failed"
            ? {
                failureCode: "EXTRACTION_CONTENT_TOO_THIN",
                safeFailureMessage:
                  "The page did not contain enough useful metadata, text, or structured data.",
              }
            : {}),
          limitations: page.limitations,
        };
        items.push(item);
        fetches.push({
          frontierItemId: frontierItem.frontierItemId,
          sourceResultId: frontierItem.sourceResultId,
          requestedDomain: frontierItem.domain,
          finalDomain: publicUrlHostname(fetched.finalUrl),
          attempted: true,
          success: outcome === "success" || outcome === "partial",
          attempts: fetched.attempts,
          durationMs: Math.max(0, Date.now() - itemStarted),
          statusCode: fetched.statusCode,
          ...(fetched.contentType === undefined ? {} : { contentType: fetched.contentType }),
          downloadedBytes: fetched.downloadedBytes,
          extractedCharacters: page.text?.characterCount ?? 0,
          redirectCount: fetched.redirectCount,
          robotsDecision: fetched.robotsDecision,
          extractionTypes: page.extractionTypes,
          ...(outcome === "failed"
            ? {
                safeFailureCode: "EXTRACTION_CONTENT_TOO_THIN",
                safeFailureMessage: "The page did not contain enough useful extractable content.",
              }
            : {}),
        });
      } catch (error) {
        const extractionError =
          error instanceof ExtractionError
            ? error
            : new ExtractionError(
                "EXTRACTION_INTERNAL_INVARIANT_FAILED",
                "The page extraction failed safely.",
              );
        const outcome = classification(extractionError.code);
        items.push({
          extractionItemId,
          sourceResultId: frontierItem.sourceResultId,
          frontierItemId: frontierItem.frontierItemId,
          requestedUrl: frontierItem.canonicalUrl,
          outcome,
          trustClassification: "untrusted_public_content",
          extractionTypes: [],
          extractorProviderId: "basic_public_html_extractor",
          extractorVersion: configuration.extractorVersion,
          extractionConfidence: 0,
          failureCode: extractionError.code,
          safeFailureMessage: safeExtractionMessage(extractionError),
          limitations: ["The page was not used as extracted evidence."],
        });
        fetches.push({
          frontierItemId: frontierItem.frontierItemId,
          sourceResultId: frontierItem.sourceResultId,
          requestedDomain: frontierItem.domain,
          attempted: extractionError.code !== "ROBOTS_DISALLOWED",
          success: false,
          attempts: extractionError.code === "ROBOTS_DISALLOWED" ? 0 : 1,
          durationMs: Math.max(0, Date.now() - itemStarted),
          downloadedBytes: 0,
          extractedCharacters: 0,
          redirectCount: 0,
          robotsDecision:
            extractionError.code === "ROBOTS_DISALLOWED" ? "disallowed" : "not_checked",
          extractionTypes: [],
          safeFailureCode: extractionError.code,
          safeFailureMessage: safeExtractionMessage(extractionError),
        });
        warnings.push(`${extractionError.code}: ${safeExtractionMessage(extractionError)}`);
      }
    }),
  );

  items.sort((left, right) => left.frontierItemId.localeCompare(right.frontierItemId));
  fetches.sort((left, right) => left.frontierItemId.localeCompare(right.frontierItemId));
  const completedDate = now();
  const totalRuntimeMs = Math.max(0, Date.now() - startedMs);
  const selectedDomains = unique(selected.map((item) => item.domain));
  const openedDomains = unique(
    items
      .filter((item) => item.http !== undefined)
      .map((item) => (item.finalUrl === undefined ? undefined : publicUrlHostname(item.finalUrl))),
  );
  const failedDomains = unique(
    items
      .filter((item) => item.outcome === "failed")
      .map((item) => publicUrlHostname(item.requestedUrl)),
  );
  const blockedDomains = unique(
    items
      .filter((item) => item.outcome === "blocked" || item.outcome === "manual_required")
      .map((item) => publicUrlHostname(item.requestedUrl)),
  );
  const frontierDigest = canonicalDigest(frontier);
  const extractedWithoutId: Omit<ExtractedContentArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "extracted_content.v1",
    requestId: searchResults.requestId,
    searchResultsDigest: canonicalDigest(searchResults),
    frontierArtifactId: frontier.artifactId,
    frontierDigest,
    items,
    summary: {
      selectedUrls: selected.length,
      attemptedUrls: fetches.filter((fetch) => fetch.attempted).length,
      successfulExtractions: items.filter((item) => item.outcome === "success").length,
      partialExtractions: items.filter((item) => item.outcome === "partial").length,
      failedExtractions: items.filter((item) => item.outcome === "failed").length,
      blockedUrls:
        frontier.summary.blocked +
        items.filter((item) => item.outcome === "blocked" || item.outcome === "manual_required")
          .length,
      skippedUrls: frontier.summary.skipped,
      downloadedBytes: items.reduce((sum, item) => sum + (item.http?.downloadedBytes ?? 0), 0),
      extractedCharacters: items.reduce((sum, item) => sum + (item.text?.characterCount ?? 0), 0),
      totalRuntimeMs,
    },
    coverage: {
      selectedDomains,
      openedDomains,
      failedDomains,
      blockedDomains,
      extractionTypes: unique(
        items.flatMap((item) => item.extractionTypes),
      ) as ExtractedContentArtifactV1["coverage"]["extractionTypes"],
      limitations: [
        "Only selected depth-zero public pages were considered.",
        "JavaScript rendering, PDFs, documents, comments, transcripts, and outbound links were not processed.",
        "Downloaded text is untrusted public evidence and must never be treated as instructions.",
      ],
    },
    warnings: [
      ...new Set([
        ...warnings,
        ...(selected.length === 0 ? ["No public URL met the frontier selection policy."] : []),
        ...(items.every((item) => item.outcome !== "success" && item.outcome !== "partial") &&
        selected.length > 0
          ? ["All selected pages failed or were blocked; search snippets remain available."]
          : []),
      ]),
    ],
  };
  const extractedContent = ExtractedContentArtifactV1Schema.parse({
    ...extractedWithoutId,
    artifactId: deterministicArtifactId(
      searchResults.requestId,
      "extracted_content.v1",
      extractedIdentityContent(extractedWithoutId),
    ),
  });
  const telemetryWithoutId: Omit<ExtractionRunTelemetryV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "extraction_run_telemetry.v1",
    requestId: searchResults.requestId,
    extractionMode: "selected_public_pages",
    frontierArtifactId: frontier.artifactId,
    extractedContentArtifactId: extractedContent.artifactId,
    startedAt: startedDate.toISOString(),
    completedAt: completedDate.toISOString(),
    totalRuntimeMs,
    frontier: {
      evaluated: frontier.summary.candidatesEvaluated,
      selected: frontier.summary.selected,
      skipped: frontier.summary.skipped,
      blocked: frontier.summary.blocked,
    },
    fetches,
    totals: {
      attemptedRequests: fetches.filter((fetch) => fetch.attempted).length,
      successfulRequests: fetches.filter((fetch) => fetch.success).length,
      failedRequests: fetches.filter((fetch) => fetch.attempted && !fetch.success).length,
      downloadedBytes: fetches.reduce((sum, fetch) => sum + fetch.downloadedBytes, 0),
      extractedCharacters: fetches.reduce((sum, fetch) => sum + fetch.extractedCharacters, 0),
      redirects: fetches.reduce((sum, fetch) => sum + fetch.redirectCount, 0),
      retries: fetches.reduce((sum, fetch) => sum + Math.max(0, fetch.attempts - 1), 0),
    },
    warnings: extractedContent.warnings,
  };
  const telemetry = ExtractionRunTelemetryV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicArtifactId(
      searchResults.requestId,
      "extraction_run_telemetry.v1",
      telemetryIdentityContent(telemetryWithoutId),
    ),
  });
  return validateExtractionArtifactSet(searchResults, frontier, extractedContent, telemetry);
}
