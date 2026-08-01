import { describe, expect, it } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { FIXTURE_CATALOG, matchFixtureRecords } from "../../src/providers/index.js";

function plan(overrides: Partial<SearchExecutionPlanV1> = {}): SearchExecutionPlanV1 {
  return {
    id: "plan_1",
    requestId: "req_1",
    subproblemId: "sub_1",
    discoveryGoal: "customer_opportunities",
    query: "podcast agency internal team video editing",
    sourceZone: "company_websites",
    searchMethod: "website_fetch",
    signalIntent: "negative_evidence",
    searchDepth: "standard",
    providerPreference: "fixture_only",
    domainPackIds: ["content-production"],
    maximumResults: 10,
    stopPolicy: { maximumQueries: 10, maximumResults: 10, maximumExpansionDepth: 0 },
    negative: true,
    ...overrides,
  };
}

describe("fixture matching", () => {
  it("scores negative, source-zone, keyword, geography, and domain matches deterministically", () => {
    const first = matchFixtureRecords(FIXTURE_CATALOG, plan());
    const second = matchFixtureRecords(FIXTURE_CATALOG, plan());
    expect(first[0]?.record.id).toBe("content-production-negative");
    expect(first.map((item) => item.record.id)).toEqual(second.map((item) => item.record.id));
    expect(first.every((item) => item.record.domainPackId === "content-production")).toBe(true);
  });

  it("does not leak records from unrelated domain packs", () => {
    const matches = matchFixtureRecords(FIXTURE_CATALOG, plan({ domainPackIds: ["agriculture"] }));
    expect(matches.every((item) => item.record.domainPackId === "agriculture")).toBe(true);
  });
});
