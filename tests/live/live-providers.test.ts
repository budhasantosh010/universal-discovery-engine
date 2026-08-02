import { beforeAll, describe, expect, it } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import {
  loadProjectEnvironment,
  parseLiveProviderConfiguration,
  type LiveProviderConfiguration,
} from "../../src/config/index.js";
import { LiveProviderExecutionStore } from "../../src/execution/index.js";
import { ProviderHttpClient } from "../../src/http/index.js";
import {
  BraveClient,
  BraveWebSearchProvider,
  HackerNewsAlgoliaClient,
  HackerNewsFirebaseClient,
  LiveProviderBudget,
  TavilyClient,
  TavilySearchProvider,
} from "../../src/providers/index.js";

const enabled = process.env["RUN_LIVE_DISCOVERY_TESTS"] === "1";
const liveDescribe = enabled ? describe : describe.skip;
let configuration: LiveProviderConfiguration;

function plan(provider: "hn" | "tavily" | "brave"): SearchExecutionPlanV1 {
  return {
    id: `plan_live_${provider}`,
    requestId: "req_live_provider_contract",
    subproblemId: `sub_live_${provider}`,
    discoveryGoal: "factual_research",
    query: provider === "hn" ? "video editing workflow" : "video editing workflow pain",
    sourceZone: provider === "hn" ? "forums_communities" : "general_web",
    searchMethod: "keyword_search",
    signalIntent: "general_relevance",
    searchDepth: "shallow",
    providerPreference: provider === "hn" ? "free_first" : "paid_allowed",
    domainPackIds: ["content-production"],
    maximumResults: 3,
    stopPolicy: {
      maximumQueries: 1,
      maximumResults: 3,
      maximumExpansionDepth: 0,
      maximumPaidCredits: provider === "hn" ? 0 : 1,
    },
    negative: false,
  };
}

function runtime() {
  const executions = new LiveProviderExecutionStore();
  const budget = new LiveProviderBudget(configuration);
  const http = new ProviderHttpClient({
    ...configuration.http,
    concurrency: 1,
  });
  return { executions, budget, http };
}

liveDescribe("live provider contracts", () => {
  beforeAll(() => {
    const environment = loadProjectEnvironment();
    configuration = parseLiveProviderConfiguration(environment, "live_search");
  });

  it("performs one HN Algolia query and at most one Firebase item lookup", async () => {
    const { executions, budget, http } = runtime();
    const algolia = new HackerNewsAlgoliaClient(http, budget, 3);
    const firebase = new HackerNewsFirebaseClient(http, budget, executions);
    const result = await algolia.search(plan("hn"));
    expect(Array.isArray(result.response.hits)).toBe(true);
    expect(result.attempts).toBeGreaterThanOrEqual(1);
    const first = result.response.hits[0];
    if (first !== undefined) {
      const item = await firebase.getItem(first.objectID, plan("hn"));
      expect(item === null || typeof item.id === "number").toBe(true);
    }
    expect(budget.used("hacker_news_algolia")).toBeLessThanOrEqual(2);
    expect(budget.used("hacker_news_firebase")).toBeLessThanOrEqual(2);
  }, 30_000);

  it("performs one Tavily basic search with at most three normalized results", async () => {
    const { executions, budget, http } = runtime();
    const apiKey = configuration.tavily.apiKey;
    if (!apiKey) throw new Error("DISCOVERY_TAVILY_API_KEY is required for live tests.");
    const provider = new TavilySearchProvider(
      new TavilyClient(http, budget, apiKey, 3),
      executions,
    );
    const results = await provider.search({ plan: plan("tavily") });
    expect(results.length).toBeLessThanOrEqual(3);
    expect(results.every((result) => result.providerId === "tavily_search")).toBe(true);
    expect(results.every((result) => result.providerCategory === "paid")).toBe(true);
    expect(executions.list()[0]?.providerUsage?.tavilyCredits).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(executions.list())).not.toContain(apiKey);
  }, 30_000);

  it("performs one Brave web search with at most three normalized results", async () => {
    const { executions, budget, http } = runtime();
    const apiKey = configuration.brave.apiKey;
    if (!apiKey) throw new Error("DISCOVERY_BRAVE_API_KEY is required for live tests.");
    const provider = new BraveWebSearchProvider(
      new BraveClient(http, budget, apiKey, 3),
      executions,
    );
    const results = await provider.search({ plan: plan("brave") });
    expect(results.length).toBeLessThanOrEqual(3);
    expect(results.every((result) => result.providerId === "brave_web_search")).toBe(true);
    expect(results.every((result) => result.providerCategory === "paid")).toBe(true);
    expect(executions.list()[0]?.providerUsage?.braveRequests).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(executions.list())).not.toContain(apiKey);
  }, 30_000);
});
