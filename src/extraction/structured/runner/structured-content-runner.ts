import type { SearchResultsArtifactV2 } from "../../../contracts/index.js";
import { ConcurrencyLimiter } from "../../../http/concurrency-limiter.js";
import type { ExtractionConfiguration } from "../../config/index.js";
import {
  canonicalDigest,
  deterministicStructuredContentItemId,
  sha256Hex,
  type CrawlFrontierArtifactV1,
  type ExtractedContentArtifactV1,
} from "../../contracts/index.js";
import {
  ExtractionError,
  PublicHttpFetcher,
  type PublicResourceFetchResult,
} from "../../fetch/index.js";
import {
  NodeExtractionDnsResolver,
  NodeSafePublicConnector,
  PublicUrlSafetyValidator,
  publicUrlHostname,
  type ExtractionDnsResolver,
  type SafePublicConnector,
} from "../../security/index.js";
import type { StructuredContentConfiguration } from "../config/index.js";
import {
  ContentParseTelemetryV1Schema,
  StructuredContentArtifactV1Schema,
  deterministicContentParseTelemetryId,
  deterministicStructuredArtifactId,
  validateStructuredContentArtifactSet,
  type ContentParseAttemptTelemetryV1,
  type ContentParseTelemetryV1,
  type ExtractionQualityV1,
  type StructuredContentArtifactV1,
  type StructuredContentItemV1,
  type StructuredParseOutcomeV1,
  type StructuredResourceKindV1,
} from "../contracts/index.js";
import {
  AnyDocWorkerClient,
  DocumentWorkerError,
  type AnyDocWorkerClientResult,
} from "../document/index.js";
import { parseStructuredHtml } from "../html/index.js";
import { structuredWordCount } from "../normalization/index.js";
import { routeFetchedContent, type ContentRouteDecision } from "../routing/index.js";

const STRUCTURED_ACCEPT = [
  "text/html",
  "application/xhtml+xml",
  "application/pdf",
  "application/msword",
  "application/vnd.ms-powerpoint",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/rtf",
  "text/rtf",
  "application/epub+zip",
  "text/csv",
  "application/csv",
  "application/octet-stream;q=0.5",
].join(",");

export interface StructuredContentRunResult {
  structuredContent: StructuredContentArtifactV1;
  telemetry: ContentParseTelemetryV1;
}

export interface StructuredContentRunnerDependencies {
  dnsResolver?: ExtractionDnsResolver;
  connector?: SafePublicConnector;
  fetcher?: PublicHttpFetcher;
  workerClient?: AnyDocWorkerClient;
  now?: () => Date;
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

function emptyQuality(input: {
  limitation: string;
  requiresOcr?: boolean;
  encrypted?: boolean;
  malformed?: boolean;
}): ExtractionQualityV1 {
  return {
    usefulCharacterCount: 0,
    headingCount: 0,
    paragraphCount: 0,
    listCount: 0,
    tableCount: 0,
    blockquoteCount: 0,
    codeBlockCount: 0,
    footnoteCount: 0,
    linkCount: 0,
    assetCount: 0,
    structurePreservationScore: 0,
    textQualityScore: 0,
    boilerplateScore: 0,
    completenessScore: 0,
    completeness: "none",
    requiresJavaScript: false,
    requiresOcr: Boolean(input.requiresOcr),
    encrypted: Boolean(input.encrypted),
    malformed: Boolean(input.malformed),
    truncated: false,
    limitations: [input.limitation],
  };
}

function outcomeForQuality(quality: ExtractionQualityV1): StructuredParseOutcomeV1 {
  if (quality.requiresOcr) return "ocr_required";
  if (quality.encrypted) return "manual_required";
  if (quality.completeness === "high" || quality.completeness === "medium") return "success";
  if (quality.completeness === "low" && quality.usefulCharacterCount > 0) return "partial";
  return "failed";
}

function workerFailureOutcome(code: string | undefined): StructuredParseOutcomeV1 {
  if (code === "DOCUMENT_OCR_REQUIRED") return "ocr_required";
  if (code === "DOCUMENT_ENCRYPTED" || code === "DOCUMENT_FORMAT_UNSUPPORTED") {
    return "manual_required";
  }
  return "failed";
}

function mappedFetchFailure(error: ExtractionError): {
  outcome: StructuredParseOutcomeV1;
  code: string;
  message: string;
} {
  if (error.code === "ROBOTS_DISALLOWED") {
    return {
      outcome: "blocked",
      code: error.code,
      message: "robots.txt disallowed this resource.",
    };
  }
  if (
    [
      "EXTRACTION_LOGIN_REQUIRED",
      "EXTRACTION_ACCESS_FORBIDDEN",
      "EXTRACTION_CHALLENGE_DETECTED",
      "EXTRACTION_JAVASCRIPT_REQUIRED",
      "MANUAL_REVIEW_REQUIRED",
    ].includes(error.code)
  ) {
    return {
      outcome: "manual_required",
      code: error.code,
      message: "The resource requires manual access or rendering review.",
    };
  }
  const code =
    error.code === "EXTRACTION_RESPONSE_TOO_LARGE"
      ? "DOCUMENT_RESPONSE_TOO_LARGE"
      : error.code === "EXTRACTION_TIMEOUT"
        ? "DOCUMENT_DOWNLOAD_TIMEOUT"
        : error.code === "EXTRACTION_CANCELLED"
          ? "DOCUMENT_DOWNLOAD_CANCELLED"
          : error.code === "EXTRACTION_RATE_LIMITED"
            ? "DOCUMENT_RATE_LIMITED"
            : "DOCUMENT_HTTP_ERROR";
  return {
    outcome: "failed",
    code,
    message: "The public resource could not be downloaded safely.",
  };
}

function baseAttempt(input: {
  item: StructuredContentItemV1;
  domain: string;
  attempted: boolean;
  downloadedBytes: number;
  durationMs: number;
  worker?: AnyDocWorkerClientResult;
}): ContentParseAttemptTelemetryV1 {
  return {
    structuredContentItemId: input.item.structuredContentItemId,
    sourceResultId: input.item.sourceResultId,
    frontierItemId: input.item.frontierItemId,
    domain: input.domain,
    resourceKind: input.item.resourceKind,
    parserProviderId: input.item.parserProviderId,
    attempted: input.attempted,
    outcome: input.item.outcome,
    downloadedBytes: input.downloadedBytes,
    markdownCharacters: input.item.markdown?.characterCount ?? 0,
    sectionCount: input.item.sections.length,
    tableCount: input.item.tables.length,
    assetCount: input.item.assets.length,
    durationMs: input.durationMs,
    ...(input.worker === undefined ? {} : { workerExitCode: input.worker.exitCode }),
    ...(input.worker?.terminated === true ? { workerTerminated: true } : {}),
    ...(input.item.failureCode === undefined ? {} : { safeFailureCode: input.item.failureCode }),
    ...(input.item.safeFailureMessage === undefined
      ? {}
      : { safeFailureMessage: input.item.safeFailureMessage }),
  };
}

function originalFileNameHint(route: ContentRouteDecision): string | undefined {
  return (
    route.originalFileNameHint ??
    (route.detectedExtension === undefined ? undefined : `resource.${route.detectedExtension}`)
  );
}

function routeOnlyItem(input: {
  requestId: string;
  sourceResultId: string;
  frontierItemId: string;
  extractionItemId?: string;
  requestedUrl: string;
  fetch: PublicResourceFetchResult;
  route: ContentRouteDecision;
  parsedAt: string;
  limitation?: string;
}): StructuredContentItemV1 {
  const parserVersion =
    input.route.parserProviderId === "basic_html_structurer"
      ? "sanitized_html_to_gfm@1.0.0"
      : "@firecrawl/anydoc@0.1.6";
  const itemId = deterministicStructuredContentItemId({
    requestId: input.requestId,
    sourceResultId: input.sourceResultId,
    frontierItemId: input.frontierItemId,
    canonicalUrl: input.fetch.finalUrl,
    parserProviderId: input.route.parserProviderId,
    parserVersion,
  });
  const outcome: StructuredParseOutcomeV1 =
    input.route.route === "manual_required" ? "manual_required" : "failed";
  const message =
    input.route.safeFailureMessage ?? "The public resource could not be parsed automatically.";
  return {
    structuredContentItemId: itemId,
    sourceResultId: input.sourceResultId,
    frontierItemId: input.frontierItemId,
    ...(input.extractionItemId === undefined ? {} : { extractionItemId: input.extractionItemId }),
    requestedUrl: input.requestedUrl,
    finalUrl: input.fetch.finalUrl,
    canonicalUrl: input.fetch.finalUrl,
    resourceKind: input.route.resourceKind,
    ...(input.route.declaredContentType === undefined
      ? {}
      : { declaredContentType: input.route.declaredContentType }),
    ...(input.route.detectedFormat === undefined
      ? {}
      : { detectedFormat: input.route.detectedFormat }),
    ...(input.route.detectedExtension === undefined
      ? {}
      : { detectedExtension: input.route.detectedExtension }),
    outcome,
    trustClassification: "untrusted_public_content",
    parserProviderId: input.route.parserProviderId,
    parserVersion,
    fetchedAt: input.fetch.fetchedAt,
    parsedAt: input.parsedAt,
    sourceMetadata: {
      ...(originalFileNameHint(input.route) === undefined
        ? {}
        : { originalFileNameHint: originalFileNameHint(input.route) }),
    },
    sections: [],
    tables: [],
    links: [],
    footnotes: [],
    assets: [],
    quality: emptyQuality({ limitation: message }),
    failureCode: input.route.failureCode ?? "DOCUMENT_FORMAT_UNSUPPORTED",
    safeFailureMessage: message,
    limitations: [
      ...input.route.limitations,
      ...(input.limitation === undefined ? [] : [input.limitation]),
    ],
  };
}

async function parseHtmlResource(input: {
  searchResults: SearchResultsArtifactV2;
  frontierItem: CrawlFrontierArtifactV1["items"][number];
  extractionItemId?: string;
  fetch: PublicResourceFetchResult;
  configuration: StructuredContentConfiguration;
  validator: PublicUrlSafetyValidator;
  signal?: AbortSignal;
  now: () => Date;
}): Promise<StructuredContentItemV1> {
  const parsed = await parseStructuredHtml({
    requestId: input.searchResults.requestId,
    sourceResultId: input.frontierItem.sourceResultId,
    frontierItemId: input.frontierItem.frontierItemId,
    fetchResult: input.fetch,
    configuration: input.configuration,
    validator: input.validator,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const outcome = outcomeForQuality(parsed.quality);
  const contentHash = sha256Hex(parsed.markdown);
  return {
    structuredContentItemId: parsed.structuredContentItemId,
    sourceResultId: input.frontierItem.sourceResultId,
    frontierItemId: input.frontierItem.frontierItemId,
    ...(input.extractionItemId === undefined ? {} : { extractionItemId: input.extractionItemId }),
    requestedUrl: input.frontierItem.canonicalUrl ?? input.frontierItem.originalUrl,
    finalUrl: input.fetch.finalUrl,
    canonicalUrl: input.fetch.finalUrl,
    resourceKind: "html_page",
    ...(input.fetch.contentType === undefined
      ? {}
      : { declaredContentType: input.fetch.contentType }),
    outcome,
    trustClassification: "untrusted_public_content",
    parserProviderId: "basic_html_structurer",
    parserVersion: input.configuration.htmlMarkdownRendererVersion,
    fetchedAt: input.fetch.fetchedAt,
    parsedAt: input.now().toISOString(),
    sourceMetadata: parsed.metadata,
    markdown: {
      content: parsed.markdown,
      characterCount: parsed.markdown.length,
      wordCount: structuredWordCount(parsed.markdown),
      truncated: parsed.markdownTruncated,
      contentHash,
      flavor: "gfm",
      generationMethod: "sanitized_html_to_gfm",
    },
    sections: parsed.sections,
    tables: parsed.tables,
    links: parsed.links,
    footnotes: parsed.footnotes,
    assets: parsed.assets,
    quality: parsed.quality,
    contentHash,
    ...(outcome === "failed"
      ? {
          failureCode: "HTML_MARKDOWN_TOO_THIN",
          safeFailureMessage: "The HTML resource did not contain enough useful structured content.",
        }
      : {}),
    limitations: parsed.limitations,
  };
}

async function parseDocumentResource(input: {
  searchResults: SearchResultsArtifactV2;
  frontierItem: CrawlFrontierArtifactV1["items"][number];
  extractionItemId?: string;
  fetch: PublicResourceFetchResult;
  route: ContentRouteDecision;
  configuration: StructuredContentConfiguration;
  workerClient: AnyDocWorkerClient;
  signal?: AbortSignal;
  now: () => Date;
}): Promise<{ item: StructuredContentItemV1; worker: AnyDocWorkerClientResult }> {
  const itemId = deterministicStructuredContentItemId({
    requestId: input.searchResults.requestId,
    sourceResultId: input.frontierItem.sourceResultId,
    frontierItemId: input.frontierItem.frontierItemId,
    canonicalUrl: input.fetch.finalUrl,
    parserProviderId: "anydoc_document_parser",
    parserVersion: input.configuration.anydocVersion,
  });
  const fileNameHint = originalFileNameHint(input.route);
  const worker = await input.workerClient.parse({
    requestId: input.searchResults.requestId,
    itemId,
    bytes: input.fetch.body,
    ...(input.route.detectedFormat === undefined
      ? input.route.detectedExtension === undefined
        ? {}
        : { formatHint: input.route.detectedExtension }
      : { formatHint: input.route.detectedFormat }),
    ...(fileNameHint === undefined ? {} : { originalFileNameHint: fileNameHint }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const response = worker.response;
  const quality =
    response.quality ??
    emptyQuality({
      limitation: response.safeFailureMessage ?? "The document parser failed safely.",
    });
  const outcome = response.success
    ? outcomeForQuality(quality)
    : workerFailureOutcome(response.failureCode);
  const normalized = response.normalizedDocument;
  const markdown = response.markdown;
  const contentHash = markdown === undefined ? undefined : sha256Hex(markdown);
  const item: StructuredContentItemV1 = {
    structuredContentItemId: itemId,
    sourceResultId: input.frontierItem.sourceResultId,
    frontierItemId: input.frontierItem.frontierItemId,
    ...(input.extractionItemId === undefined ? {} : { extractionItemId: input.extractionItemId }),
    requestedUrl: input.frontierItem.canonicalUrl ?? input.frontierItem.originalUrl,
    finalUrl: input.fetch.finalUrl,
    canonicalUrl: input.fetch.finalUrl,
    resourceKind: input.route.resourceKind,
    ...(input.fetch.contentType === undefined
      ? {}
      : { declaredContentType: input.fetch.contentType }),
    ...(response.detectedFormat === undefined
      ? input.route.detectedFormat === undefined
        ? {}
        : { detectedFormat: input.route.detectedFormat }
      : { detectedFormat: response.detectedFormat }),
    ...(input.route.detectedExtension === undefined
      ? {}
      : { detectedExtension: input.route.detectedExtension }),
    outcome,
    trustClassification: "untrusted_public_content",
    parserProviderId: "anydoc_document_parser",
    parserVersion: input.configuration.anydocVersion,
    fetchedAt: input.fetch.fetchedAt,
    parsedAt: input.now().toISOString(),
    sourceMetadata: normalized?.metadata ?? {
      ...(originalFileNameHint(input.route) === undefined
        ? {}
        : { originalFileNameHint: originalFileNameHint(input.route) }),
    },
    ...(markdown === undefined || contentHash === undefined
      ? {}
      : {
          markdown: {
            content: markdown,
            characterCount: markdown.length,
            wordCount: structuredWordCount(markdown),
            truncated: response.markdownTruncated ?? quality.truncated,
            contentHash,
            flavor: "gfm",
            generationMethod: "anydoc_to_gfm",
          },
          contentHash,
        }),
    sections: normalized?.sections ?? [],
    tables: normalized?.tables ?? [],
    links: normalized?.links ?? [],
    footnotes: normalized?.footnotes ?? [],
    assets: normalized?.assets ?? [],
    quality,
    ...(response.failureCode === undefined ? {} : { failureCode: response.failureCode }),
    ...(response.safeFailureMessage === undefined
      ? {}
      : { safeFailureMessage: response.safeFailureMessage }),
    limitations: [
      ...input.route.limitations,
      ...quality.limitations,
      ...(response.success
        ? []
        : ["The failed document parse was not used as structured evidence."]),
      "Macros, formulas, scripts, external links, and embedded objects were never executed.",
    ],
  };
  return { item, worker };
}

export async function runSelectedStructuredContentParsing(
  searchResults: SearchResultsArtifactV2,
  frontier: CrawlFrontierArtifactV1,
  extractedContent: ExtractedContentArtifactV1 | undefined,
  extractionConfiguration: ExtractionConfiguration,
  configuration: StructuredContentConfiguration,
  dependencies: StructuredContentRunnerDependencies = {},
  signal?: AbortSignal,
): Promise<StructuredContentRunResult> {
  if (configuration.mode !== "selected_resources") {
    throw new Error("The structured-content runner requires selected_resources mode.");
  }
  const now = dependencies.now ?? (() => new Date());
  const startedDate = now();
  const startedMs = Date.now();
  const dnsResolver = dependencies.dnsResolver ?? new NodeExtractionDnsResolver();
  const validator = new PublicUrlSafetyValidator(dnsResolver);
  const connector = dependencies.connector ?? new NodeSafePublicConnector();
  const fetcher =
    dependencies.fetcher ??
    new PublicHttpFetcher(extractionConfiguration, validator, connector, now);
  const workerClient = dependencies.workerClient ?? new AnyDocWorkerClient(configuration);
  const workerLimiter = new ConcurrencyLimiter(configuration.anydocWorkerConcurrency);
  const extractionByFrontierId = new Map(
    (extractedContent?.items ?? []).map((item) => [item.frontierItemId, item]),
  );
  const selected = frontier.items
    .filter(
      (item): item is typeof item & { canonicalUrl: string; domain: string } =>
        item.status === "selected" && item.canonicalUrl !== undefined && item.domain !== undefined,
    )
    .slice(0, configuration.maximumResources);
  const itemPromises: Promise<{
    item: StructuredContentItemV1;
    attempt: ContentParseAttemptTelemetryV1;
    workerStarted: boolean;
    workerFailed: boolean;
    workerTimedOut: boolean;
    workerCancelled: boolean;
  }>[] = [];
  let documentResources = 0;

  for (const frontierItem of selected) {
    const itemStarted = Date.now();
    const extractionItemId = extractionByFrontierId.get(
      frontierItem.frontierItemId,
    )?.extractionItemId;
    let fetched: PublicResourceFetchResult;
    try {
      fetched = await fetcher.fetchResource(
        frontierItem.canonicalUrl,
        { maximumBytes: configuration.maximumDocumentBytes, accept: STRUCTURED_ACCEPT },
        signal,
      );
    } catch (error) {
      const extractionError =
        error instanceof ExtractionError
          ? error
          : new ExtractionError("EXTRACTION_HTTP_ERROR", "The resource fetch failed safely.");
      const mapped = mappedFetchFailure(extractionError);
      const itemId = deterministicStructuredContentItemId({
        requestId: searchResults.requestId,
        sourceResultId: frontierItem.sourceResultId,
        frontierItemId: frontierItem.frontierItemId,
        canonicalUrl: frontierItem.canonicalUrl,
        parserProviderId: "anydoc_document_parser",
        parserVersion: configuration.anydocVersion,
      });
      const item: StructuredContentItemV1 = {
        structuredContentItemId: itemId,
        sourceResultId: frontierItem.sourceResultId,
        frontierItemId: frontierItem.frontierItemId,
        ...(extractionItemId === undefined ? {} : { extractionItemId }),
        requestedUrl: frontierItem.canonicalUrl,
        resourceKind: "unknown_document",
        outcome: mapped.outcome,
        trustClassification: "untrusted_public_content",
        parserProviderId: "anydoc_document_parser",
        parserVersion: configuration.anydocVersion,
        sourceMetadata: {},
        sections: [],
        tables: [],
        links: [],
        footnotes: [],
        assets: [],
        quality: emptyQuality({ limitation: mapped.message }),
        failureCode: mapped.code,
        safeFailureMessage: mapped.message,
        limitations: ["The resource was not used as structured evidence."],
      };
      itemPromises.push(
        Promise.resolve({
          item,
          attempt: baseAttempt({
            item,
            domain: frontierItem.domain,
            attempted: false,
            downloadedBytes: 0,
            durationMs: Math.max(0, Date.now() - itemStarted),
          }),
          workerStarted: false,
          workerFailed: false,
          workerTimedOut: false,
          workerCancelled: false,
        }),
      );
      continue;
    }
    const route = routeFetchedContent({
      bytes: fetched.body,
      ...(fetched.contentType === undefined ? {} : { contentType: fetched.contentType }),
      ...(fetched.contentDisposition === undefined
        ? {}
        : { contentDisposition: fetched.contentDisposition }),
      finalUrl: fetched.finalUrl,
    });
    if (route.route === "html_structurer") {
      itemPromises.push(
        (async () => {
          try {
            fetcher.validateHtmlResult(fetched);
            const item = await parseHtmlResource({
              searchResults,
              frontierItem,
              ...(extractionItemId === undefined ? {} : { extractionItemId }),
              fetch: fetched,
              configuration,
              validator,
              ...(signal === undefined ? {} : { signal }),
              now,
            });
            return {
              item,
              attempt: baseAttempt({
                item,
                domain: frontierItem.domain,
                attempted: true,
                downloadedBytes: fetched.downloadedBytes,
                durationMs: Math.max(0, Date.now() - itemStarted),
              }),
              workerStarted: false,
              workerFailed: false,
              workerTimedOut: false,
              workerCancelled: false,
            };
          } catch (error) {
            const extractionError =
              error instanceof ExtractionError
                ? error
                : new ExtractionError(
                    "HTML_MARKDOWN_RENDER_FAILED",
                    "The HTML structurer failed safely.",
                  );
            const mapped = mappedFetchFailure(extractionError);
            const failedRoute: ContentRouteDecision = {
              ...route,
              route: "manual_required",
              failureCode: mapped.code,
              safeFailureMessage: mapped.message,
              limitations: [
                ...route.limitations,
                "The HTML resource was not used as structured evidence.",
              ],
            };
            const item = routeOnlyItem({
              requestId: searchResults.requestId,
              sourceResultId: frontierItem.sourceResultId,
              frontierItemId: frontierItem.frontierItemId,
              ...(extractionItemId === undefined ? {} : { extractionItemId }),
              requestedUrl: frontierItem.canonicalUrl,
              fetch: fetched,
              route: failedRoute,
              parsedAt: now().toISOString(),
            });
            return {
              item,
              attempt: baseAttempt({
                item,
                domain: frontierItem.domain,
                attempted: true,
                downloadedBytes: fetched.downloadedBytes,
                durationMs: Math.max(0, Date.now() - itemStarted),
              }),
              workerStarted: false,
              workerFailed: false,
              workerTimedOut: false,
              workerCancelled: false,
            };
          } finally {
            fetched.body.fill(0);
          }
        })(),
      );
      continue;
    }
    const documentRoute = route.route === "anydoc_document_parser";
    if (!documentRoute || !configuration.anydocEnabled) {
      const item = routeOnlyItem({
        requestId: searchResults.requestId,
        sourceResultId: frontierItem.sourceResultId,
        frontierItemId: frontierItem.frontierItemId,
        ...(extractionItemId === undefined ? {} : { extractionItemId }),
        requestedUrl: frontierItem.canonicalUrl,
        fetch: fetched,
        route,
        parsedAt: now().toISOString(),
        ...(!configuration.anydocEnabled && documentRoute
          ? { limitation: "AnyDoc document parsing is disabled by configuration." }
          : {}),
      });
      itemPromises.push(
        Promise.resolve({
          item,
          attempt: baseAttempt({
            item,
            domain: frontierItem.domain,
            attempted: true,
            downloadedBytes: fetched.downloadedBytes,
            durationMs: Math.max(0, Date.now() - itemStarted),
          }),
          workerStarted: false,
          workerFailed: false,
          workerTimedOut: false,
          workerCancelled: false,
        }),
      );
      fetched.body.fill(0);
      continue;
    }
    if (documentResources >= configuration.maximumDocumentResources) {
      const budgetRoute: ContentRouteDecision = {
        ...route,
        route: "manual_required",
        failureCode: "STRUCTURED_CONTENT_BUDGET_INVALID",
        safeFailureMessage:
          "The document was not parsed because the configured document budget was reached.",
        limitations: [...route.limitations, "The document resource budget was exhausted."],
      };
      const item = routeOnlyItem({
        requestId: searchResults.requestId,
        sourceResultId: frontierItem.sourceResultId,
        frontierItemId: frontierItem.frontierItemId,
        ...(extractionItemId === undefined ? {} : { extractionItemId }),
        requestedUrl: frontierItem.canonicalUrl,
        fetch: fetched,
        route: budgetRoute,
        parsedAt: now().toISOString(),
      });
      itemPromises.push(
        Promise.resolve({
          item,
          attempt: baseAttempt({
            item,
            domain: frontierItem.domain,
            attempted: true,
            downloadedBytes: fetched.downloadedBytes,
            durationMs: Math.max(0, Date.now() - itemStarted),
          }),
          workerStarted: false,
          workerFailed: false,
          workerTimedOut: false,
          workerCancelled: false,
        }),
      );
      fetched.body.fill(0);
      continue;
    }
    documentResources += 1;
    itemPromises.push(
      workerLimiter.run(async () => {
        try {
          const parsed = await parseDocumentResource({
            searchResults,
            frontierItem,
            ...(extractionItemId === undefined ? {} : { extractionItemId }),
            fetch: fetched,
            route,
            configuration,
            workerClient,
            ...(signal === undefined ? {} : { signal }),
            now,
          });
          return {
            item: parsed.item,
            attempt: baseAttempt({
              item: parsed.item,
              domain: frontierItem.domain,
              attempted: true,
              downloadedBytes: fetched.downloadedBytes,
              durationMs: Math.max(0, Date.now() - itemStarted),
              worker: parsed.worker,
            }),
            workerStarted: true,
            workerFailed: !parsed.worker.response.success,
            workerTimedOut: false,
            workerCancelled: false,
          };
        } catch (error) {
          const workerError =
            error instanceof DocumentWorkerError
              ? error
              : new DocumentWorkerError(
                  "DOCUMENT_WORKER_EXIT_FAILED",
                  "The local document parser failed safely.",
                );
          const itemId = deterministicStructuredContentItemId({
            requestId: searchResults.requestId,
            sourceResultId: frontierItem.sourceResultId,
            frontierItemId: frontierItem.frontierItemId,
            canonicalUrl: fetched.finalUrl,
            parserProviderId: "anydoc_document_parser",
            parserVersion: configuration.anydocVersion,
          });
          const item: StructuredContentItemV1 = {
            structuredContentItemId: itemId,
            sourceResultId: frontierItem.sourceResultId,
            frontierItemId: frontierItem.frontierItemId,
            ...(extractionItemId === undefined ? {} : { extractionItemId }),
            requestedUrl: frontierItem.canonicalUrl,
            finalUrl: fetched.finalUrl,
            canonicalUrl: fetched.finalUrl,
            resourceKind: route.resourceKind,
            ...(fetched.contentType === undefined
              ? {}
              : { declaredContentType: fetched.contentType }),
            ...(route.detectedFormat === undefined ? {} : { detectedFormat: route.detectedFormat }),
            outcome: "failed",
            trustClassification: "untrusted_public_content",
            parserProviderId: "anydoc_document_parser",
            parserVersion: configuration.anydocVersion,
            fetchedAt: fetched.fetchedAt,
            parsedAt: now().toISOString(),
            sourceMetadata: {
              ...(originalFileNameHint(route) === undefined
                ? {}
                : { originalFileNameHint: originalFileNameHint(route) }),
            },
            sections: [],
            tables: [],
            links: [],
            footnotes: [],
            assets: [],
            quality: emptyQuality({ limitation: workerError.message }),
            failureCode: workerError.code,
            safeFailureMessage: workerError.message,
            limitations: ["The failed worker output was not used as structured evidence."],
          };
          return {
            item,
            attempt: {
              ...baseAttempt({
                item,
                domain: frontierItem.domain,
                attempted: true,
                downloadedBytes: fetched.downloadedBytes,
                durationMs: Math.max(0, Date.now() - itemStarted),
              }),
              ...(workerError.exitCode === undefined
                ? {}
                : { workerExitCode: workerError.exitCode }),
              ...(workerError.terminated ? { workerTerminated: true } : {}),
            },
            workerStarted: true,
            workerFailed: true,
            workerTimedOut: workerError.code === "DOCUMENT_WORKER_TIMEOUT",
            workerCancelled: workerError.code === "DOCUMENT_WORKER_CANCELLED",
          };
        } finally {
          fetched.body.fill(0);
        }
      }),
    );
  }

  const completed = await Promise.all(itemPromises);
  const items = completed
    .map((entry) => entry.item)
    .sort((left, right) => left.frontierItemId.localeCompare(right.frontierItemId));
  const attempts = completed
    .map((entry) => entry.attempt)
    .sort((left, right) => left.frontierItemId.localeCompare(right.frontierItemId));
  const totalRuntimeMs = Math.max(0, Date.now() - startedMs);
  const outcomeCount = (outcome: StructuredParseOutcomeV1) =>
    items.filter((item) => item.outcome === outcome).length;
  const documentKinds = new Set<StructuredResourceKindV1>([
    "pdf_document",
    "word_document",
    "presentation",
    "spreadsheet",
    "opendocument_text",
    "opendocument_presentation",
    "opendocument_spreadsheet",
    "rich_text_document",
    "epub_document",
    "csv_document",
    "unknown_document",
  ]);
  const structuredWithoutId: Omit<StructuredContentArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "structured_content.v1",
    requestId: searchResults.requestId,
    searchResultsDigest: canonicalDigest(searchResults),
    frontierArtifactId: frontier.artifactId,
    frontierDigest: canonicalDigest(frontier),
    ...(extractedContent === undefined
      ? {}
      : {
          extractedContentArtifactId: extractedContent.artifactId,
          extractedContentDigest: canonicalDigest(extractedContent),
        }),
    parserPolicy: {
      policyVersion: configuration.parserPolicyVersion,
      maximumResources: configuration.maximumResources,
      maximumMarkdownCharactersPerResource: configuration.maximumMarkdownCharactersPerResource,
      maximumSectionsPerResource: configuration.maximumSectionsPerResource,
      maximumTablesPerResource: configuration.maximumTablesPerResource,
      maximumLinksPerResource: configuration.maximumLinksPerResource,
      maximumAssetsPerResource: configuration.maximumAssetsPerResource,
    },
    items,
    summary: {
      selectedResources: items.length,
      attemptedResources: items.filter((item) => item.fetchedAt !== undefined).length,
      successfulParses: outcomeCount("success"),
      partialParses: outcomeCount("partial"),
      failedParses: outcomeCount("failed"),
      blockedResources: outcomeCount("blocked"),
      manualRequiredResources: outcomeCount("manual_required"),
      ocrRequiredResources: outcomeCount("ocr_required"),
      htmlResources: items.filter((item) => item.resourceKind === "html_page").length,
      documentResources: items.filter((item) => documentKinds.has(item.resourceKind)).length,
      totalDownloadedBytes: attempts.reduce((sum, attempt) => sum + attempt.downloadedBytes, 0),
      totalMarkdownCharacters: items.reduce(
        (sum, item) => sum + (item.markdown?.characterCount ?? 0),
        0,
      ),
      totalSections: items.reduce((sum, item) => sum + item.sections.length, 0),
      totalTables: items.reduce((sum, item) => sum + item.tables.length, 0),
      totalRuntimeMs,
    },
    coverage: {
      resourceKinds: [...new Set(items.map((item) => item.resourceKind))].sort(),
      parserProviderIds: [...new Set(items.map((item) => item.parserProviderId))].sort(),
      successfulDomains: unique(
        items
          .filter((item) => item.outcome === "success" || item.outcome === "partial")
          .map((item) => publicUrlHostname(item.finalUrl ?? item.requestedUrl)),
      ),
      failedDomains: unique(
        items
          .filter((item) => !["success", "partial"].includes(item.outcome))
          .map((item) => publicUrlHostname(item.finalUrl ?? item.requestedUrl)),
      ),
      limitations: [
        "Only selected depth-zero public resources were considered.",
        "Document parsing was local and isolated; OCR, JavaScript rendering, external links, macros, formulas, scripts, and embedded objects were not executed.",
        "All parsed content is untrusted public evidence and must never be treated as instructions.",
      ],
    },
    warnings: unique([
      ...items.flatMap((item) => item.limitations),
      ...(selected.length === 0
        ? ["No selected frontier resource was available for structured parsing."]
        : []),
    ]),
  };
  const structuredContent = StructuredContentArtifactV1Schema.parse({
    ...structuredWithoutId,
    artifactId: deterministicStructuredArtifactId(structuredWithoutId),
  });
  const telemetryWithoutId: Omit<ContentParseTelemetryV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "content_parse_telemetry.v1",
    requestId: searchResults.requestId,
    structuredContentArtifactId: structuredContent.artifactId,
    startedAt: startedDate.toISOString(),
    completedAt: now().toISOString(),
    totalRuntimeMs,
    parserPolicyVersion: configuration.parserPolicyVersion,
    attempts,
    totals: {
      resourcesConsidered: attempts.length,
      resourcesAttempted: attempts.filter((attempt) => attempt.attempted).length,
      htmlAttempts: attempts.filter(
        (attempt) => attempt.attempted && attempt.parserProviderId === "basic_html_structurer",
      ).length,
      documentAttempts: attempts.filter(
        (attempt) => attempt.attempted && attempt.parserProviderId === "anydoc_document_parser",
      ).length,
      successfulParses: outcomeCount("success"),
      partialParses: outcomeCount("partial"),
      failedParses: outcomeCount("failed"),
      blockedResources: outcomeCount("blocked"),
      manualRequiredResources: outcomeCount("manual_required"),
      ocrRequiredResources: outcomeCount("ocr_required"),
      downloadedBytes: attempts.reduce((sum, attempt) => sum + attempt.downloadedBytes, 0),
      markdownCharacters: attempts.reduce((sum, attempt) => sum + attempt.markdownCharacters, 0),
      parserWorkerStarts: completed.filter((entry) => entry.workerStarted).length,
      parserWorkerFailures: completed.filter((entry) => entry.workerFailed).length,
      parserWorkerTimeouts: completed.filter((entry) => entry.workerTimedOut).length,
      parserWorkerCancellations: completed.filter((entry) => entry.workerCancelled).length,
    },
    warnings: structuredContent.warnings,
  };
  const telemetry = ContentParseTelemetryV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicContentParseTelemetryId(telemetryWithoutId),
  });
  return validateStructuredContentArtifactSet(
    searchResults,
    frontier,
    extractedContent,
    structuredContent,
    telemetry,
  );
}
