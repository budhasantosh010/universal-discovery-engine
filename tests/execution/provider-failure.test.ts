import { describe, expect, it } from "vitest";
import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { executeSearchPlan } from "../../src/execution/index.js";
import type { DiscoveryProvider } from "../../src/providers/index.js";

const plan: SearchExecutionPlanV1 = {
  id: "plan_failure",
  requestId: "req_failure",
  subproblemId: "sub_failure",
  discoveryGoal: "customer_opportunities",
  query: "fixture failure",
  sourceZone: "general_web",
  searchMethod: "keyword_search",
  signalIntent: "general_relevance",
  searchDepth: "standard",
  providerPreference: "fixture_only",
  domainPackIds: ["generic-business"],
  maximumResults: 5,
  stopPolicy: { maximumQueries: 5, maximumResults: 5, maximumExpansionDepth: 0 },
  negative: false,
};

function provider(search: DiscoveryProvider["search"]): DiscoveryProvider {
  return {
    id: "failing_fixture",
    category: "fixture",
    capabilities: {
      providerId: "failing_fixture",
      searchMethods: ["keyword_search"],
      sourceZones: ["general_web"],
      supportsFreshnessFilter: false,
      supportsGeoFilter: false,
      supportsLanguageFilter: false,
      supportsPagination: false,
      supportsMonitoring: false,
      supportsStructuredData: false,
      estimatedCostPerRequest: 0,
      riskLevel: "low",
    },
    search,
  };
}

describe("provider failure isolation", () => {
  it("captures a thrown provider error without corrupting execution", async () => {
    const result = await executeSearchPlan({
      executionId: "execution_0001",
      plan,
      provider: provider(() => Promise.reject(new Error("fixture provider exploded"))),
      now: () => "2026-08-01T00:00:00.000Z",
    });
    expect(result.results).toEqual([]);
    expect(result.records[0]?.success).toBe(false);
    expect(result.errors[0]?.message).toContain("exploded");
  });

  it("rejects malformed provider results with context", async () => {
    const malformed = {} as RawSearchResultV1;
    const result = await executeSearchPlan({
      executionId: "execution_0001",
      plan,
      provider: provider(() => Promise.resolve([malformed])),
      now: () => "2026-08-01T00:00:00.000Z",
    });
    expect(result.records[0]?.success).toBe(false);
    expect(result.errors[0]?.code).toBe("MALFORMED_PROVIDER_RESULT");
  });
});
