import { describe, expect, it } from "vitest";
import type { NormalizedDiscoveryResultV2 } from "../../src/contracts/index.js";
import { dedupeResults } from "../../src/dedupe/index.js";

function result(
  id: string,
  providerId: string,
  url: string,
  title = "Editing workflow",
): NormalizedDiscoveryResultV2 {
  return {
    id,
    queryId: "query_1",
    query: "video editing",
    providerId,
    providerCategory: "paid",
    discoveryGoal: "customer_opportunities",
    searchMethod: "keyword_search",
    sourceZone: "general_web",
    signalIntent: "complaint",
    title,
    snippet: "Manual editing workflow causes delays.",
    url,
    domain: new URL(url).hostname,
    discoveredAt: "2026-08-02T00:00:00.000Z",
    credibility: "medium",
    riskLevel: "low",
  };
}

describe("cross-provider deduplication", () => {
  it("deduplicates the same canonical URL across Tavily and Brave", () => {
    const deduped = dedupeResults([
      result("tavily", "tavily_search", "https://example.com/path"),
      result("brave", "brave_web_search", "https://example.com/path"),
    ]);
    expect(deduped.results).toHaveLength(1);
    expect(deduped.groups[0]?.duplicateCount).toBe(1);
  });

  it("does not merge different pages from the same company", () => {
    const deduped = dedupeResults([
      result("one", "tavily_search", "https://example.com/one", "Editing workflow one"),
      result("two", "brave_web_search", "https://example.com/two", "Editing workflow two"),
    ]);
    expect(deduped.results).toHaveLength(2);
  });
});
