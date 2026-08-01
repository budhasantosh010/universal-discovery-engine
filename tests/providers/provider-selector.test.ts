import { describe, expect, it } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import {
  FixtureProvider,
  ProviderError,
  ProviderRegistry,
  selectProvider,
} from "../../src/providers/index.js";

function plan(preference: SearchExecutionPlanV1["providerPreference"]): SearchExecutionPlanV1 {
  return {
    id: "plan_1",
    requestId: "req_1",
    subproblemId: "sub_1",
    discoveryGoal: "customer_opportunities",
    query: "podcast agency video editing",
    sourceZone: "forums_communities",
    searchMethod: "keyword_search",
    signalIntent: "direct_purchase",
    searchDepth: "standard",
    providerPreference: preference,
    domainPackIds: ["content-production"],
    maximumResults: 10,
    stopPolicy: { maximumQueries: 10, maximumResults: 10, maximumExpansionDepth: 0 },
    negative: false,
  };
}

describe("provider selector", () => {
  const registry = new ProviderRegistry([new FixtureProvider()]);

  it("selects fixture only when explicitly requested", () => {
    expect(selectProvider(plan("fixture_only"), registry).id).toBe("fixture_search_provider");
  });

  it.each(["free_first", "paid_allowed", "paid_only", "manual_only"] as const)(
    "does not silently substitute fixture for %s",
    (preference) => {
      expect(() => selectProvider(plan(preference), registry)).toThrow(ProviderError);
    },
  );
});
