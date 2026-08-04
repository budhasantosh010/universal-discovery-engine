/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from "vitest";
import { buildCrawlFrontier, parseExtractionConfiguration } from "../../src/extraction/index.js";
import { publicSearchResults } from "./test-helpers.js";

function configuration(environment: Record<string, string> = {}) {
  return parseExtractionConfiguration({
    DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
    DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
    ...environment,
  });
}

describe("C1-I deterministic crawl frontier", () => {
  it("builds stable IDs, digest, ordering, and priorities", () => {
    const search = publicSearchResults([
      "https://alpha.example/articles/workflow-backlog",
      "https://beta.example/jobs/video-editor",
      "https://gamma.example/products/editor-automation",
    ]);
    const first = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    const second = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    expect(first).toEqual(second);
    expect(first.artifactId).toMatch(/^artifact_[a-f0-9]{64}$/u);
    expect(first.searchResultsDigest).toMatch(/^[a-f0-9]{64}$/u);
    expect(first.items.every((item) => item.priority >= 0 && item.priority <= 1)).toBe(true);
    expect(first.summary.selected).toBe(3);
  });

  it("applies total URL cap after scoring", () => {
    const search = publicSearchResults([
      "https://a.example/articles/one",
      "https://b.example/articles/two",
      "https://c.example/articles/three",
    ]);
    const frontier = buildCrawlFrontier(
      search,
      configuration({
        DISCOVERY_EXTRACTION_MAX_URLS: "2",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "2",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
      }),
      new Date("2026-08-01T00:00:00Z"),
    );
    expect(frontier.summary.selected).toBe(2);
    expect(frontier.items.some((item) => item.skipOrBlockCode === "FRONTIER_TOTAL_CAP")).toBe(true);
  });

  it("applies per-query cap", () => {
    const search = publicSearchResults([
      "https://a.example/articles/one",
      "https://b.example/articles/two",
      "https://c.example/articles/three",
      "https://d.example/articles/four",
    ]);
    for (const result of search.results) result.queryId = "same_query";
    const frontier = buildCrawlFrontier(
      search,
      configuration({ DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1" }),
      new Date("2026-08-01T00:00:00Z"),
    );
    expect(frontier.summary.selected).toBe(1);
    expect(
      frontier.items.filter((item) => item.skipOrBlockCode === "FRONTIER_QUERY_CAP"),
    ).toHaveLength(3);
  });

  it("applies per-domain cap", () => {
    const search = publicSearchResults([
      "https://same.example/articles/one",
      "https://same.example/articles/two",
      "https://same.example/articles/three",
    ]);
    const frontier = buildCrawlFrontier(
      search,
      configuration({ DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1" }),
      new Date("2026-08-01T00:00:00Z"),
    );
    expect(frontier.summary.selected).toBe(1);
    expect(
      frontier.items.filter((item) => item.skipOrBlockCode === "FRONTIER_DOMAIN_CAP"),
    ).toHaveLength(2);
  });

  it("deduplicates one canonical URL discovered through tracking variants", () => {
    const search = publicSearchResults([
      "https://example.com/article?utm_source=a",
      "https://example.com/article?utm_medium=b",
    ]);
    const frontier = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    expect(frontier.summary.selected).toBe(1);
    expect(frontier.items.some((item) => item.skipOrBlockCode === "DUPLICATE_CANONICAL_URL")).toBe(
      true,
    );
  });

  it("records unsupported document extensions as blocked rather than fetching them", () => {
    const search = publicSearchResults(["https://example.com/report.pdf"]);
    const frontier = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    expect(frontier.summary.blocked).toBe(1);
    expect(frontier.items[0]).toMatchObject({
      status: "blocked",
      skipOrBlockCode: "EXTRACTION_CONTENT_TYPE_UNSUPPORTED",
    });
  });

  it("records login-oriented social platforms as manual only", () => {
    const search = publicSearchResults(["https://www.linkedin.com/company/example"]);
    const frontier = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    expect(frontier.items[0]).toMatchObject({
      status: "manual_required",
      skipOrBlockCode: "MANUAL_REVIEW_REQUIRED",
    });
  });

  it("prefers a specific article over a generic homepage", () => {
    const search = publicSearchResults([
      "https://example.com/",
      "https://another.example/articles/video-editing-backlog-case-study",
    ]);
    search.results[0]!.title = "Home";
    search.results[0]!.snippet = "General company homepage.";
    const frontier = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    const homepage = frontier.items.find((item) => item.sourceResultId === "result_public_1")!;
    const article = frontier.items.find((item) => item.sourceResultId === "result_public_2")!;
    expect(article.priority).toBeGreaterThan(homepage.priority);
  });

  it("rewards official credibility over an otherwise equivalent low-credibility page", () => {
    const search = publicSearchResults([
      "https://official.example/articles/workflow",
      "https://low.example/articles/workflow",
    ]);
    search.results[0]!.credibility = "official";
    search.results[1]!.credibility = "low";
    search.results[1]!.title = search.results[0]!.title;
    search.results[1]!.snippet = search.results[0]!.snippet;
    const frontier = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    const official = frontier.items.find((item) => item.sourceResultId === "result_public_1")!;
    const low = frontier.items.find((item) => item.sourceResultId === "result_public_2")!;
    expect(official.priority).toBeGreaterThan(low.priority);
  });

  it("uses neutral freshness when publication date is missing", () => {
    const search = publicSearchResults(["https://example.com/articles/workflow"]);
    delete search.results[0]!.publishedAt;
    const frontier = buildCrawlFrontier(search, configuration(), new Date("2026-08-01T00:00:00Z"));
    expect(frontier.items[0]!.priorityComponents.freshness).toBe(0.5);
  });

  it("filters candidates below minimum priority while preserving the reason", () => {
    const search = publicSearchResults(["https://example.com/"]);
    search.results[0]!.title = "Home";
    search.results[0]!.snippet = "General.";
    search.results[0]!.credibility = "low";
    search.results[0]!.riskLevel = "high";
    const frontier = buildCrawlFrontier(
      search,
      configuration({ DISCOVERY_EXTRACTION_MIN_PRIORITY: "0.9" }),
      new Date("2026-08-01T00:00:00Z"),
    );
    expect(frontier.summary.selected).toBe(0);
    expect(frontier.items[0]).toMatchObject({
      status: "skipped",
      skipOrBlockCode: "FRONTIER_MINIMUM_PRIORITY",
    });
  });
});
