import { describe, expect, it } from "vitest";
import { SearchExecutionPlanV1Schema } from "../../src/contracts/index.js";

const plan = {
  id: "plan_1",
  requestId: "req_1",
  subproblemId: "sub_1",
  discoveryGoal: "customer_opportunities",
  query: "fixture query",
  sourceZone: "custom:regional_portal",
  searchMethod: "custom:catalog_search",
  signalIntent: "custom:capacity_signal",
  searchDepth: "standard",
  providerPreference: "fixture_only",
  domainPackIds: ["generic-business"],
  maximumResults: 10,
  stopPolicy: { maximumQueries: 10, maximumResults: 10, maximumExpansionDepth: 0 },
  negative: false,
};

describe("SearchExecutionPlanV1", () => {
  it("supports normalized custom extension values", () => {
    expect(SearchExecutionPlanV1Schema.parse(plan).sourceZone).toBe("custom:regional_portal");
  });

  it("rejects malformed custom values", () => {
    expect(() =>
      SearchExecutionPlanV1Schema.parse({ ...plan, sourceZone: "custom:bad value" }),
    ).toThrow();
  });
});
