import { describe, expect, it } from "vitest";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import { LiveProviderBudget, ProviderError } from "../../src/providers/index.js";

describe("live provider budgets", () => {
  it("prevents provider requests from exceeding per-run limits", () => {
    const configuration = parseLiveProviderConfiguration({
      DISCOVERY_PROVIDER_MODE: "fixture_only",
      DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN: "1",
      DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN: "1",
      DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN: "1",
      DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN: "1",
    });
    const budget = new LiveProviderBudget(configuration);
    budget.consume("tavily_search");
    expect(budget.remaining("tavily_search")).toBe(0);
    expect(() => budget.consume("tavily_search")).toThrow(ProviderError);
    expect(budget.snapshot().tavily_search).toEqual({ used: 1, limit: 1 });
  });
});
