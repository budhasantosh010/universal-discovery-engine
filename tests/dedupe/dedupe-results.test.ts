import { describe, expect, it } from "vitest";
import type { NormalizedDiscoveryResultV2 } from "../../src/contracts/index.js";
import { dedupeResults } from "../../src/dedupe/index.js";

function result(overrides: Partial<NormalizedDiscoveryResultV2>): NormalizedDiscoveryResultV2 {
  return {
    id: "result_1",
    queryId: "query_1",
    query: "fixture query",
    providerId: "fixture_search_provider",
    providerCategory: "fixture",
    discoveryGoal: "customer_opportunities",
    searchMethod: "keyword_search",
    sourceZone: "general_web",
    signalIntent: "direct_purchase",
    title: "Fixture demand",
    snippet: "Fixture data only: demand signal.",
    url: "https://example.invalid/demand",
    domain: "example.invalid",
    discoveredAt: "2026-08-01T00:00:00.000Z",
    credibility: "medium",
    ...overrides,
  };
}

describe("deduplication", () => {
  it("deduplicates normalized URLs and preserves more complete/high-credibility fields", () => {
    const deduped = dedupeResults([
      result({ id: "one", snippet: "short", credibility: "medium" }),
      result({
        id: "two",
        snippet: "a much more complete fixture snippet",
        credibility: "official",
        authorOrCompany: "Fixture Company",
      }),
    ]);
    expect(deduped.results).toHaveLength(1);
    expect(deduped.groups[0]?.duplicateCount).toBe(1);
    expect(deduped.results[0]).toMatchObject({
      credibility: "official",
      authorOrCompany: "Fixture Company",
      snippet: "a much more complete fixture snippet",
    });
  });

  it("does not merge different claims merely because they share a company", () => {
    const deduped = dedupeResults([
      result({ id: "one", title: "Hiring signal", url: "https://example.invalid/jobs" }),
      result({ id: "two", title: "Complaint signal", url: "https://example.invalid/reviews" }),
    ]);
    expect(deduped.results).toHaveLength(2);
  });
});
