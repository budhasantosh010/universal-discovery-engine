import { describe, expect, it, vi } from "vitest";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import {
  assertProviderAllowedByPolicy,
  executePolicyRoute,
  ProviderError,
  routeProviders,
} from "../../src/providers/index.js";
import { createLiveDiscoveryContext } from "../../src/runner/index.js";
import { fetchInputUrl } from "../fetch-helpers.js";
import { fixedClock } from "../helpers.js";

function plan(): SearchExecutionPlanV1 {
  return {
    id: "plan_policy_1",
    requestId: "req_policy_1",
    subproblemId: "sub_policy_1",
    discoveryGoal: "Find video editing teams",
    query: "video editing workflow",
    sourceZone: "general_web",
    searchMethod: "keyword_search",
    signalIntent: "general_relevance",
    searchDepth: "standard",
    providerPreference: "free_first",
    domainPackIds: ["content-production"],
    maximumResults: 3,
    stopPolicy: { maximumQueries: 1, maximumResults: 3, maximumExpansionDepth: 0 },
    negative: false,
  };
}

function configuration(
  policy: "free_only" | "balanced" | "paid_deep",
  overrides: Record<string, string | undefined> = {},
) {
  return parseLiveProviderConfiguration(
    {
      DISCOVERY_PROVIDER_MODE: "live_search",
      DISCOVERY_LIVE_PROVIDER_POLICY: policy,
      DISCOVERY_LIVE_PROVIDERS:
        "searxng_search,duckduckgo_html_search,startpage_html_search,tavily_search,brave_web_search",
      DISCOVERY_SEARXNG_URL: "https://search.example.test",
      DISCOVERY_TAVILY_API_KEY: "fake-tavily",
      DISCOVERY_BRAVE_API_KEY: "fake-brave",
      DISCOVERY_HTTP_MAX_ATTEMPTS: "1",
      DISCOVERY_FREE_SEARCH_MIN_RESULTS: "1",
      DISCOVERY_FREE_SEARCH_MIN_UNIQUE_DOMAINS: "1",
      DISCOVERY_FREE_SEARCH_MIN_RELEVANT_RATIO: "0",
      DISCOVERY_FREE_SEARCH_MAX_DUPLICATE_RATIO: "1",
      ...overrides,
    },
    "live_search",
  );
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function html(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "text/html" } });
}

async function execute(input: {
  policy: "free_only" | "balanced" | "paid_deep";
  fetchImplementation: typeof fetch;
  overrides?: Record<string, string | undefined>;
}) {
  const configured = configuration(input.policy, input.overrides);
  const context = createLiveDiscoveryContext(configured, fixedClock, {
    fetchImplementation: input.fetchImplementation,
    delay: () => Promise.resolve(),
  });
  const currentPlan = plan();
  return await executePolicyRoute({
    plan: currentPlan,
    route: routeProviders(currentPlan, context.providers, configured),
    context,
    configuration: configured,
  });
}

describe("free-search policy executor", () => {
  it("stops after sufficient SearXNG coverage and never reaches paid providers", async () => {
    const requests: string[] = [];
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      requests.push(url);
      if (url.includes("search.example.test")) {
        return Promise.resolve(
          json({
            results: [
              {
                title: "Video editing workflow",
                url: "https://free.example/workflow",
                content: "Video editing workflow for teams",
              },
            ],
          }),
        );
      }
      return Promise.reject(new Error(`paid or unexpected request: ${url}`));
    });
    const result = await execute({ policy: "free_only", fetchImplementation });
    expect(result.trace.finalDecision).toBe("sufficient_free_coverage");
    expect(result.trace.attempts.map((attempt) => attempt.providerId)).toEqual(["searxng_search"]);
    expect(requests).toHaveLength(1);
    expect(requests.some((url) => /tavily|brave/i.test(url))).toBe(false);
  });

  it("continues from unconfigured SearXNG through challenged DuckDuckGo to Startpage", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("duckduckgo")) {
        return Promise.resolve(html("<html><body>CAPTCHA verify you are human</body></html>"));
      }
      if (url.includes("startpage")) {
        return Promise.resolve(
          html(
            '<html><body><form><article class="result"><a class="result-title" href="https://free.example/result">Video editing workflow</a><p class="description">Video editing workflow for teams</p></article></form></body></html>',
          ),
        );
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    const result = await execute({
      policy: "free_only",
      fetchImplementation,
      overrides: { DISCOVERY_SEARXNG_URL: undefined },
    });
    expect(result.trace.finalDecision).toBe("sufficient_free_coverage");
    expect(result.trace.attempts.map((attempt) => attempt.providerId)).toEqual([
      "searxng_search",
      "duckduckgo_html_search",
      "startpage_html_search",
    ]);
    expect(result.trace.attempts[0]).toMatchObject({ attempted: false });
    expect(result.trace.attempts[1]).toMatchObject({
      outcome: "failed",
      safeFailureCode: "DDG_CHALLENGE_DETECTED",
    });
    expect(result.results[0]?.providerId).toBe("startpage_html_search");
  });

  it("returns honest incomplete coverage when free providers succeed with zero results", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("search.example.test")) return Promise.resolve(json({ results: [] }));
      if (url.includes("duckduckgo")) {
        return Promise.resolve(
          html("<html><body><form>DuckDuckGo No results found.</form></body></html>"),
        );
      }
      if (url.includes("startpage")) {
        return Promise.resolve(
          html("<html><body><form>Startpage No results were found.</form></body></html>"),
        );
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    const result = await execute({
      policy: "free_only",
      fetchImplementation,
      overrides: { DISCOVERY_FREE_SEARCH_MIN_RESULTS: "5" },
    });
    expect(result.trace.finalDecision).toBe("incomplete_free_coverage");
    expect(result.warnings.join(" ")).toContain("FREE_SEARCH_COVERAGE_INSUFFICIENT");
    expect(result.records.every((record) => record.providerCategory === "free")).toBe(true);
  });

  it("uses paid fallback under balanced only after free coverage is insufficient", async () => {
    const order: string[] = [];
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("search.example.test")) {
        order.push("searxng");
        return Promise.resolve(json({ results: [] }));
      }
      if (url.includes("duckduckgo")) {
        order.push("ddg");
        return Promise.resolve(
          html("<html><body><form>DuckDuckGo No results found.</form></body></html>"),
        );
      }
      if (url.includes("startpage")) {
        order.push("startpage");
        return Promise.resolve(
          html("<html><body><form>Startpage No results found.</form></body></html>"),
        );
      }
      if (url.includes("api.tavily.com")) {
        order.push("tavily");
        return Promise.resolve(
          json({
            results: [
              {
                title: "Paid fallback",
                url: "https://paid.example/result",
                content: "Video editing workflow",
              },
            ],
            usage: { credits: 1 },
          }),
        );
      }
      return Promise.reject(new Error(`unexpected request: ${url}`));
    });
    const result = await execute({ policy: "balanced", fetchImplementation });
    expect(order).toEqual(["searxng", "ddg", "startpage", "tavily"]);
    expect(result.trace.finalDecision).toBe("paid_fallback_used");
    expect(result.trace.paidFallbackReason).toContain("Accepted results");
    expect(
      result.records.find((record) => record.providerId === "tavily_search")?.estimatedCost,
    ).toBe(1);
  });

  it("distinguishes an all-provider query failure from zero results", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("search.example.test")) return Promise.resolve(json({}, 503));
      return Promise.resolve(html("<html><body>CAPTCHA verify you are human</body></html>"));
    });
    const result = await execute({ policy: "free_only", fetchImplementation });
    expect(result.trace.finalDecision).toBe("all_providers_failed");
    expect(result.warnings.join(" ")).toContain("FREE_SEARCH_QUERY_ALL_PROVIDERS_FAILED");
  });

  it("hard-blocks paid providers under free_only before execution", () => {
    const configured = configuration("free_only");
    try {
      assertProviderAllowedByPolicy(
        {
          id: "tavily_search",
          category: "paid",
          capabilities: {
            providerId: "tavily_search",
            searchMethods: ["keyword_search"],
            sourceZones: ["general_web"],
            supportsFreshnessFilter: true,
            supportsGeoFilter: true,
            supportsLanguageFilter: false,
            supportsPagination: false,
            supportsMonitoring: false,
            supportsStructuredData: true,
            estimatedCostPerRequest: 1,
            riskLevel: "low",
          },
          search: () => Promise.reject(new Error("must not execute")),
        },
        configured,
      );
      throw new Error("Expected policy guard failure.");
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as ProviderError).code).toBe("PAID_PROVIDER_BLOCKED_BY_POLICY");
    }
  });
});
