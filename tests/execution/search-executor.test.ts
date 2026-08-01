import { describe, expect, it } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { executeSearchPlan } from "../../src/execution/index.js";
import { FixtureProvider } from "../../src/providers/index.js";

const plan: SearchExecutionPlanV1 = {
  id: "plan_1",
  requestId: "req_1",
  subproblemId: "sub_1",
  discoveryGoal: "customer_opportunities",
  query: "podcast agency video editing",
  sourceZone: "forums_communities",
  searchMethod: "keyword_search",
  signalIntent: "direct_purchase",
  searchDepth: "standard",
  providerPreference: "fixture_only",
  domainPackIds: ["content-production"],
  maximumResults: 5,
  stopPolicy: { maximumQueries: 5, maximumResults: 5, maximumExpansionDepth: 0 },
  negative: false,
};

describe("search executor", () => {
  it("records successful zero-cost fixture execution", async () => {
    const result = await executeSearchPlan({
      executionId: "execution_0001",
      plan,
      provider: new FixtureProvider(undefined, () => "2026-08-01T00:00:00.000Z"),
      now: () => "2026-08-01T00:00:00.000Z",
    });
    expect(result.errors).toEqual([]);
    expect(result.records[0]).toMatchObject({
      executionId: "execution_0001",
      success: true,
      estimatedCost: 0,
    });
    expect(result.results.length).toBeGreaterThan(0);
  });
});
