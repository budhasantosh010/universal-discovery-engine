/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-type-assertion */
import { describe, expect, it } from "vitest";
import {
  CrawlFrontierArtifactV1Schema,
  ExtractedContentArtifactV1Schema,
  ExtractionRunTelemetryV1Schema,
  canonicalDigest,
  deterministicArtifactId,
  deterministicExtractionItemId,
  deterministicFrontierItemId,
} from "../../src/extraction/index.js";

const components = {
  queryMatch: 0.8,
  sourceCredibility: 0.85,
  freshness: 0.7,
  entitySpecificity: 0.9,
  signalStrength: 0.8,
  novelty: 1,
  extractionCostPenalty: 0,
  platformRiskPenalty: 0.1,
  duplicationPenalty: 0,
};

function frontier() {
  return {
    schemaVersion: "1.0",
    artifactKind: "crawl_frontier.v1",
    artifactId: "artifact_frontier",
    requestId: "req_contract",
    searchResultsDigest: "a".repeat(64),
    extractionMode: "selected_public_pages",
    selectionPolicy: {
      maximumUrls: 8,
      maximumUrlsPerQuery: 3,
      maximumUrlsPerDomain: 2,
      minimumPriority: 0.45,
      maximumDepth: 0,
    },
    summary: {
      candidatesEvaluated: 1,
      eligibleCandidates: 1,
      selected: 1,
      skipped: 0,
      blocked: 0,
    },
    items: [
      {
        frontierItemId: "frontier_1",
        sourceResultId: "result_1",
        originalUrl: "https://example.com/article",
        canonicalUrl: "https://example.com/article",
        domain: "example.com",
        sourceZone: "general_web",
        signalIntent: "complaint",
        searchMethod: "keyword_search",
        priority: 0.8,
        priorityComponents: components,
        selectionReasons: ["Specific page."],
        depth: 0,
        status: "selected",
        riskLevel: "low",
        discoveredAt: "2026-08-01T00:00:00.000Z",
      },
    ],
    warnings: ["Bounded frontier."],
  };
}

function extracted() {
  return {
    schemaVersion: "1.0",
    artifactKind: "extracted_content.v1",
    artifactId: "artifact_extracted",
    requestId: "req_contract",
    searchResultsDigest: "a".repeat(64),
    frontierArtifactId: "artifact_frontier",
    frontierDigest: "b".repeat(64),
    items: [
      {
        extractionItemId: "extraction_1",
        sourceResultId: "result_1",
        frontierItemId: "frontier_1",
        requestedUrl: "https://example.com/article",
        finalUrl: "https://example.com/article",
        canonicalUrl: "https://example.com/article",
        outcome: "success",
        trustClassification: "untrusted_public_content",
        fetchedAt: "2026-08-01T00:00:02.000Z",
        http: {
          statusCode: 200,
          contentType: "text/html",
          downloadedBytes: 500,
          redirectCount: 0,
        },
        metadata: { title: "Article" },
        text: {
          content: "Useful public evidence text.",
          characterCount: 28,
          wordCount: 4,
          truncated: false,
          contentHash: "c".repeat(64),
          extractionMethod: "article_element",
        },
        extractionTypes: ["page_metadata", "page_text"],
        extractorProviderId: "basic_public_html_extractor",
        extractorVersion: "basic_public_html_extractor@1.0.0",
        extractionConfidence: 0.9,
        limitations: [],
      },
    ],
    summary: {
      selectedUrls: 1,
      attemptedUrls: 1,
      successfulExtractions: 1,
      partialExtractions: 0,
      failedExtractions: 0,
      blockedUrls: 0,
      skippedUrls: 0,
      downloadedBytes: 500,
      extractedCharacters: 28,
      totalRuntimeMs: 10,
    },
    coverage: {
      selectedDomains: ["example.com"],
      openedDomains: ["example.com"],
      failedDomains: [],
      blockedDomains: [],
      extractionTypes: ["page_metadata", "page_text"],
      limitations: ["No JavaScript rendering."],
    },
    warnings: [],
  };
}

function telemetry() {
  return {
    schemaVersion: "1.0",
    artifactKind: "extraction_run_telemetry.v1",
    artifactId: "artifact_telemetry",
    requestId: "req_contract",
    extractionMode: "selected_public_pages",
    frontierArtifactId: "artifact_frontier",
    extractedContentArtifactId: "artifact_extracted",
    startedAt: "2026-08-01T00:00:01.000Z",
    completedAt: "2026-08-01T00:00:02.000Z",
    totalRuntimeMs: 1000,
    frontier: { evaluated: 1, selected: 1, skipped: 0, blocked: 0 },
    fetches: [
      {
        frontierItemId: "frontier_1",
        sourceResultId: "result_1",
        requestedDomain: "example.com",
        finalDomain: "example.com",
        attempted: true,
        success: true,
        attempts: 1,
        durationMs: 10,
        statusCode: 200,
        contentType: "text/html",
        downloadedBytes: 500,
        extractedCharacters: 28,
        redirectCount: 0,
        robotsDecision: "allowed",
        extractionTypes: ["page_metadata", "page_text"],
      },
    ],
    totals: {
      attemptedRequests: 1,
      successfulRequests: 1,
      failedRequests: 0,
      downloadedBytes: 500,
      extractedCharacters: 28,
      redirects: 0,
      retries: 0,
    },
    warnings: [],
  };
}

describe("C1-I companion artifact contracts", () => {
  it("accepts valid strict frontier, extracted-content, and telemetry artifacts", () => {
    expect(CrawlFrontierArtifactV1Schema.parse(frontier()).artifactKind).toBe("crawl_frontier.v1");
    expect(ExtractedContentArtifactV1Schema.parse(extracted()).artifactKind).toBe(
      "extracted_content.v1",
    );
    expect(ExtractionRunTelemetryV1Schema.parse(telemetry()).artifactKind).toBe(
      "extraction_run_telemetry.v1",
    );
  });

  it.each([
    ["artifactKind", "wrong"],
    ["schemaVersion", "2.0"],
  ])("rejects invalid frontier %s", (key, value) => {
    expect(() => CrawlFrontierArtifactV1Schema.parse({ ...frontier(), [key]: value })).toThrow();
  });

  it("rejects invalid priority bounds", () => {
    const value = frontier();
    value.items[0]!.priority = 1.1;
    expect(() => CrawlFrontierArtifactV1Schema.parse(value)).toThrow();
  });

  it("rejects unknown frontier status", () => {
    const value = frontier() as Record<string, unknown>;
    const items = value["items"] as Array<Record<string, unknown>>;
    items[0]!["status"] = "queued_forever";
    expect(() => CrawlFrontierArtifactV1Schema.parse(value)).toThrow();
  });

  it("rejects duplicate frontier IDs", () => {
    const value = frontier();
    value.items.push(structuredClone(value.items[0]!));
    value.summary.candidatesEvaluated = 2;
    value.summary.selected = 2;
    expect(() => CrawlFrontierArtifactV1Schema.parse(value)).toThrow(/unique/u);
  });

  it("rejects duplicate extraction IDs", () => {
    const value = extracted();
    value.items.push(structuredClone(value.items[0]!));
    value.summary.successfulExtractions = 2;
    expect(() => ExtractedContentArtifactV1Schema.parse(value)).toThrow(/unique/u);
  });

  it("rejects rawHtml and arbitrary response fields", () => {
    const value = extracted() as Record<string, unknown>;
    (value["items"] as Array<Record<string, unknown>>)[0]!["rawHtml"] = "<html>secret</html>";
    expect(() => ExtractedContentArtifactV1Schema.parse(value)).toThrow();
  });

  it("rejects declared text counts that do not match content", () => {
    const value = extracted();
    value.items[0]!.text!.characterCount = 99;
    expect(() => ExtractedContentArtifactV1Schema.parse(value)).toThrow(/characterCount/u);
  });

  it("rejects impossible telemetry totals", () => {
    const value = telemetry();
    value.totals.attemptedRequests = 2;
    expect(() => ExtractionRunTelemetryV1Schema.parse(value)).toThrow(/attempted/u);
  });

  it("generates stable canonical digests and deterministic IDs", () => {
    expect(canonicalDigest({ b: 2, a: 1 })).toBe(canonicalDigest({ a: 1, b: 2 }));
    expect(deterministicArtifactId("req", "kind", { a: 1 })).toBe(
      deterministicArtifactId("req", "kind", { a: 1 }),
    );
    expect(deterministicFrontierItemId("req", "result", "https://example.com/")).toMatch(
      /^frontier_[a-f0-9]{64}$/u,
    );
    expect(deterministicExtractionItemId("req", "frontier", "https://example.com/")).toMatch(
      /^extraction_[a-f0-9]{64}$/u,
    );
  });
});
