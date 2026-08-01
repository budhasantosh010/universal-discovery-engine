import { describe, expect, it } from "vitest";
import { FixtureProvider } from "../../src/providers/index.js";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";

const plan: SearchExecutionPlanV1 = {
  id: "plan_fixture",
  requestId: "req_fixture",
  subproblemId: "sub_fixture",
  discoveryGoal: "customer_opportunities",
  query: "podcast agency video editing seeking support",
  sourceZone: "forums_communities",
  searchMethod: "keyword_search",
  signalIntent: "direct_purchase",
  searchDepth: "standard",
  providerPreference: "fixture_only",
  domainPackIds: ["content-production"],
  maximumResults: 10,
  stopPolicy: { maximumQueries: 10, maximumResults: 10, maximumExpansionDepth: 0 },
  negative: false,
};

describe("fixture provider", () => {
  it("returns targeted fixture records with zero-cost capability", async () => {
    const provider = new FixtureProvider(undefined, () => "2026-08-01T00:00:00.000Z");
    const results = await provider.search({ plan });
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(2);
    expect(results.every((result) => result.providerCategory === "fixture")).toBe(true);
    expect(results.every((result) => result.url.includes("content-production.invalid"))).toBe(true);
    expect(provider.capabilities.estimatedCostPerRequest).toBe(0);
  });
});
