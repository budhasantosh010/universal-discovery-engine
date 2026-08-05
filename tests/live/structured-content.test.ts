import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  AnyDocWorkerClient,
  buildCrawlFrontier,
  parseExtractionConfiguration,
  parseStructuredContentConfiguration,
  runSelectedStructuredContentParsing,
} from "../../src/extraction/index.js";
import { runDiscoveryFromFile } from "../../src/cli/run-discovery.js";
import { publicSearchResults } from "../extraction/test-helpers.js";

const enabled = process.env["RUN_LIVE_STRUCTURED_CONTENT_TESTS"] === "1";
const suite = enabled ? describe : describe.skip;
const cleanupPaths: string[] = [];

function extractionConfiguration(maximum = 1) {
  return parseExtractionConfiguration({
    DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
    DISCOVERY_EXTRACTION_MAX_URLS: String(maximum),
    DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: String(maximum),
    DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: String(maximum),
    DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
    DISCOVERY_EXTRACTION_MAX_CONCURRENCY: "1",
    DISCOVERY_EXTRACTION_MAX_DOMAIN_CONCURRENCY: "1",
    DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
    DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "true",
  });
}

function structuredConfiguration(name: string, maximum = 1) {
  const root = resolve("outputs", `.live-structured-${name}-${String(process.pid)}`);
  cleanupPaths.push(root);
  return parseStructuredContentConfiguration(
    {
      DISCOVERY_STRUCTURED_CONTENT_MODE: "selected_resources",
      DISCOVERY_STRUCTURED_MAX_RESOURCES: String(maximum),
      DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES: String(maximum),
      DISCOVERY_ANYDOC_TEMP_ROOT: root,
    },
    "selected_resources",
    maximum,
    maximum,
  );
}

async function liveResource(url: string, name: string) {
  const search = publicSearchResults([url]);
  const extraction = extractionConfiguration();
  const frontier = buildCrawlFrontier(search, extraction, new Date(), {
    allowStructuredDocuments: true,
  });
  return await runSelectedStructuredContentParsing(
    search,
    frontier,
    undefined,
    extraction,
    structuredConfiguration(name),
  );
}

afterAll(async () => {
  await Promise.all(
    cleanupPaths.map(async (path) => await rm(path, { recursive: true, force: true })),
  );
});

suite("C1-I.5 live structured-content proofs", () => {
  it("fetches a stable public HTML page through the safe connector and emits structured Markdown", async () => {
    const result = await liveResource("https://www.rfc-editor.org/rfc/rfc9110.html", "html");
    const item = result.structuredContent.items[0];
    expect(item?.resourceKind).toBe("html_page");
    expect(item?.markdown?.content.length).toBeGreaterThan(1_000);
    expect(item?.sections.length).toBeGreaterThan(1);
    expect(item?.contentHash).toBe(item?.markdown?.contentHash);
    expect(JSON.stringify(result)).not.toContain("rawHtml");
  }, 120_000);

  it("downloads and parses a stable public text PDF through the isolated AnyDoc worker", async () => {
    const configuration = structuredConfiguration("pdf");
    const search = publicSearchResults([
      "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
    ]);
    const extraction = extractionConfiguration();
    const frontier = buildCrawlFrontier(search, extraction, new Date(), {
      allowStructuredDocuments: true,
    });
    const result = await runSelectedStructuredContentParsing(
      search,
      frontier,
      undefined,
      extraction,
      configuration,
    );
    const item = result.structuredContent.items[0];
    expect(item?.resourceKind).toBe("pdf_document");
    expect(["success", "partial"]).toContain(item?.outcome);
    expect(item?.markdown?.content.length).toBeGreaterThan(0);
    expect(result.telemetry.totals.parserWorkerStarts).toBe(1);
    expect(result.telemetry.totals.parserWorkerTimeouts).toBe(0);
    expect(await readdir(configuration.anydocTemporaryRoot)).toEqual([]);
  }, 120_000);

  it("routes a controlled office document to AnyDoc and preserves structured sections", async () => {
    const configuration = structuredConfiguration("office");
    const worker = new AnyDocWorkerClient(configuration);
    const result = await worker.parse({
      requestId: "request_live_office",
      itemId: "item_live_office",
      bytes: new Uint8Array(
        await readFile(resolve("tests/fixtures/structured/docx/handmade-rich.docx")),
      ),
      formatHint: "docx",
    });
    expect(result.response.success).toBe(true);
    expect(result.response.markdown?.length).toBeGreaterThan(0);
    expect(result.response.normalizedDocument?.sections.length).toBeGreaterThan(0);
    expect(await readdir(configuration.anydocTemporaryRoot)).toEqual([]);
  });

  it("classifies a controlled image-only PDF as OCR-required without an OCR request", async () => {
    const configuration = structuredConfiguration("ocr");
    const worker = new AnyDocWorkerClient(configuration);
    const result = await worker.parse({
      requestId: "request_live_ocr",
      itemId: "item_live_ocr",
      bytes: new Uint8Array(
        await readFile(resolve("tests/fixtures/structured/pdf/image-only.pdf")),
      ),
      formatHint: "pdf",
    });
    expect(result.response.success).toBe(false);
    expect(result.response.failureCode).toBe("DOCUMENT_OCR_REQUIRED");
    expect(result.response.quality?.requiresOcr).toBe(true);
    expect(await readdir(configuration.anydocTemporaryRoot)).toEqual([]);
  });

  it("performs real free-only search and parses a selected public document with zero paid usage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "live-structured-search-"));
    cleanupPaths.push(directory);
    const requestPath = join(directory, "request.json");
    const outputPath = join(directory, "search-results.v2.json");
    await writeFile(
      requestPath,
      `${JSON.stringify({
        schemaVersion: "1.0",
        artifactKind: "discovery_request.v1",
        goal: "evidence_collection",
        description:
          "Find public PDF accessibility standards and reports from standards organizations. Prefer direct text-based PDF documents.",
        answerRequirement: {
          outputType: "evidence_collection",
          completenessTarget: "balanced",
          evidenceRequirement: "multiple_sources",
          maximumResults: 8,
        },
        retrievalObjective: {
          recallPriority: 0.8,
          precisionPriority: 0.8,
          freshnessPriority: 0.4,
          authorityPriority: 0.9,
          diversityPriority: 0.5,
        },
        subject: {
          type: "document",
          name: "web accessibility standards PDF",
          description: "Public text-based PDF standards and reports from standards organizations",
        },
        targetEntityTypes: ["standards_organization"],
        buyerHypotheses: [],
        geography: {},
        temporal: { intent: "current", maxAgeDays: 3650 },
        languages: ["en"],
        exclusions: [],
        domainPackIds: ["generic-business"],
        discoveryMode: "free_only",
        providerPreference: "free_first",
      })}\n`,
      "utf8",
    );
    const run = await runDiscoveryFromFile(requestPath, outputPath, {
      providerMode: "live_search",
      providerPolicy: "free_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 8,
      structuredContentMode: "selected_resources",
      maximumStructuredResources: 8,
      maximumDocumentResources: 4,
      environment: {
        DISCOVERY_LIVE_PROVIDERS:
          "hacker_news_algolia,hacker_news_firebase,duckduckgo_html_search,startpage_html_search",
        DISCOVERY_LIVE_MAX_QUERIES: "2",
        DISCOVERY_MAX_RESULTS_PER_PROVIDER: "8",
        DISCOVERY_DDG_ENABLED: "true",
        DISCOVERY_STARTPAGE_ENABLED: "true",
        DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "8",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "3",
        DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
        DISCOVERY_STRUCTURED_MAX_RESOURCES: "8",
        DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES: "4",
      },
    });
    if (run.telemetry === undefined || run.structured === undefined) {
      throw new Error("The live structured run omitted required sidecars.");
    }
    const usage = run.telemetry.usage;
    const documents = run.structured.structuredContent.items.filter(
      (item) => item.resourceKind !== "html_page" && item.resourceKind !== "unknown_document",
    );
    const totalProviderRequests =
      usage.tavilyRequests +
      usage.braveRequests +
      usage.hackerNewsAlgoliaRequests +
      usage.hackerNewsFirebaseRequests +
      (usage.searxngRequests ?? 0) +
      (usage.duckDuckGoRequests ?? 0) +
      (usage.startpageRequests ?? 0);
    expect(documents.length).toBeGreaterThan(0);
    expect(usage.tavilyRequests).toBe(0);
    expect(usage.braveRequests).toBe(0);
    expect(usage.tavilyCredits).toBe(0);
    expect(run.structured.telemetry.totals.parserWorkerStarts).toBeGreaterThan(0);
    console.log(
      `C1I5_LIVE_USAGE=${JSON.stringify({
        searchProviderRequests: totalProviderRequests,
        resourcesEvaluated: run.structured.structuredContent.summary.selectedResources,
        resourcesSelected: run.structured.structuredContent.summary.selectedResources,
        htmlResourcesParsed: run.structured.structuredContent.summary.htmlResources,
        documentResourcesParsed: documents.filter((item) =>
          ["success", "partial"].includes(item.outcome),
        ).length,
        partialParses: run.structured.structuredContent.summary.partialParses,
        ocrRequired: run.structured.structuredContent.summary.ocrRequiredResources,
        manualRequired: run.structured.structuredContent.summary.manualRequiredResources,
        failedParses: run.structured.structuredContent.summary.failedParses,
        downloadedBytes: run.structured.structuredContent.summary.totalDownloadedBytes,
        markdownCharacters: run.structured.structuredContent.summary.totalMarkdownCharacters,
        sections: run.structured.structuredContent.summary.totalSections,
        tables: run.structured.structuredContent.summary.totalTables,
        workerStarts: run.structured.telemetry.totals.parserWorkerStarts,
        workerFailures: run.structured.telemetry.totals.parserWorkerFailures,
        workerTimeouts: run.structured.telemetry.totals.parserWorkerTimeouts,
        paidProviderRequests: usage.tavilyRequests + usage.braveRequests,
        paidCredits: usage.tavilyCredits,
      })}`,
    );
  }, 180_000);
});
