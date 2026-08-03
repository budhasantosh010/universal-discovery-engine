import { describe, expect, it } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import type { DiscoveryProvider } from "../../src/providers/index.js";
import { ProviderRegistry, routeProviders } from "../../src/providers/index.js";

function provider(
  id: string,
  category: "free" | "paid",
  sourceZones: SearchExecutionPlanV1["sourceZone"][],
): DiscoveryProvider {
  return {
    id,
    category,
    capabilities: {
      providerId: id,
      searchMethods: ["keyword_search", "website_fetch", "site_search"],
      sourceZones,
      supportsFreshnessFilter: true,
      supportsGeoFilter: true,
      supportsLanguageFilter: true,
      supportsPagination: false,
      supportsMonitoring: false,
      supportsStructuredData: true,
      riskLevel: "low",
    },
    search: () => Promise.resolve([]),
  };
}

function plan(overrides: Partial<SearchExecutionPlanV1> = {}): SearchExecutionPlanV1 {
  return {
    id: "plan_route_1",
    requestId: "req_route_1",
    subproblemId: "sub_route_1",
    discoveryGoal: "customer_opportunities",
    query: "video editing workflow pain",
    sourceZone: "general_web",
    searchMethod: "keyword_search",
    signalIntent: "complaint",
    searchDepth: "standard",
    providerPreference: "paid_allowed",
    domainPackIds: ["content-production"],
    maximumResults: 8,
    stopPolicy: { maximumQueries: 4, maximumResults: 8, maximumExpansionDepth: 0 },
    negative: false,
    ...overrides,
  };
}

function configuration(strategy: "tavily_first" | "brave_first" | "fanout") {
  return parseLiveProviderConfiguration(
    {
      DISCOVERY_PROVIDER_MODE: "live_search",
      DISCOVERY_LIVE_PROVIDER_POLICY: "paid_deep",
      DISCOVERY_LIVE_PROVIDERS:
        "hacker_news_algolia,hacker_news_firebase,tavily_search,brave_web_search",
      DISCOVERY_TAVILY_API_KEY: "fake-tavily",
      DISCOVERY_BRAVE_API_KEY: "fake-brave",
      DISCOVERY_BROAD_PROVIDER_STRATEGY: strategy,
    },
    "live_search",
  );
}

const registry = new ProviderRegistry([
  provider("hacker_news_algolia", "free", [
    "forums_communities",
    "deep_comments",
    "developer_ecosystem",
    "social_posts",
  ]),
  provider("tavily_search", "paid", [
    "general_web",
    "company_websites",
    "industry_publications",
    "news_media",
  ]),
  provider("brave_web_search", "paid", [
    "general_web",
    "company_websites",
    "industry_publications",
    "news_media",
  ]),
]);

describe("live provider router", () => {
  it("routes HN community and deep-comment plans only to HN Algolia", () => {
    expect(
      routeProviders(
        plan({ sourceZone: "forums_communities", query: "video editing" }),
        registry,
        configuration("tavily_first"),
      ).providers.map((item) => item.id),
    ).toEqual(["hacker_news_algolia"]);
    expect(
      routeProviders(
        plan({ sourceZone: "deep_comments", query: "Hacker News editing" }),
        registry,
        configuration("tavily_first"),
      ).behavior,
    ).toBe("single");
  });

  it("does not route generic social posts to HN without explicit HN intent", () => {
    expect(
      routeProviders(
        plan({ sourceZone: "social_posts", query: "video editing" }),
        registry,
        configuration("tavily_first"),
      ).providers,
    ).toEqual([]);
  });

  it.each([
    ["tavily_first", ["tavily_search", "brave_web_search"]],
    ["brave_first", ["brave_web_search", "tavily_search"]],
  ] as const)("orders %s broad-provider fallback", (strategy, expected) => {
    const route = routeProviders(plan(), registry, configuration(strategy));
    expect(route.behavior).toBe("fallback");
    expect(route.providers.map((item) => item.id)).toEqual(expected);
  });

  it("fanouts only across the two configured broad providers", () => {
    const route = routeProviders(plan(), registry, configuration("fanout"));
    expect(route.behavior).toBe("fanout");
    expect(route.providers.map((item) => item.id)).toEqual(["tavily_search", "brave_web_search"]);
  });

  it("returns an explicit coverage gap for unsupported zones", () => {
    expect(
      routeProviders(
        plan({ sourceZone: "job_boards", searchMethod: "structured_filter" }),
        registry,
        configuration("fanout"),
      ).providers,
    ).toEqual([]);
  });
});
