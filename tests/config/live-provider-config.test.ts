import { describe, expect, it } from "vitest";
import {
  LiveProviderConfigurationError,
  parseLiveProviderConfiguration,
  publicConfigurationFingerprint,
} from "../../src/config/index.js";

function environment(overrides: Record<string, string | undefined> = {}) {
  return {
    DISCOVERY_PROVIDER_MODE: "live_search",
    DISCOVERY_LIVE_PROVIDER_POLICY: "paid_deep",
    DISCOVERY_LIVE_PROVIDERS:
      "hacker_news_algolia,hacker_news_firebase,tavily_search,brave_web_search",
    DISCOVERY_TAVILY_API_KEY: "fake-tavily-key",
    DISCOVERY_BRAVE_API_KEY: "fake-brave-key",
    DISCOVERY_HTTP_TIMEOUT_MS: "15000",
    DISCOVERY_HTTP_MAX_ATTEMPTS: "2",
    DISCOVERY_HTTP_CONCURRENCY: "3",
    DISCOVERY_LIVE_MAX_QUERIES: "4",
    DISCOVERY_MAX_RESULTS_PER_PROVIDER: "8",
    DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN: "4",
    DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN: "8",
    DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN: "3",
    DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN: "3",
    DISCOVERY_TAVILY_SEARCH_DEPTH: "basic",
    DISCOVERY_BROAD_PROVIDER_STRATEGY: "tavily_first",
    ...overrides,
  };
}

function expectConfigurationCode(
  overrides: Record<string, string | undefined>,
  code: string,
): void {
  try {
    parseLiveProviderConfiguration(environment(overrides));
    throw new Error("expected configuration failure");
  } catch (error) {
    expect(error).toBeInstanceOf(LiveProviderConfigurationError);
    expect((error as LiveProviderConfigurationError).code).toBe(code);
    expect(String(error)).not.toContain("fake-tavily-key");
    expect(String(error)).not.toContain("fake-brave-key");
  }
}

describe("live provider configuration", () => {
  it("defaults fixture runtime and live policy independently", () => {
    const configuration = parseLiveProviderConfiguration({});
    expect(configuration.mode).toBe("fixture_only");
    expect(configuration.policy).toBe("free_only");
    expect(configuration.tavily.apiKey).toBeUndefined();
    expect(configuration.brave.apiKey).toBeUndefined();
  });

  it.each(["free_only", "balanced", "paid_deep"] as const)("parses %s policy", (policy) => {
    const configured = parseLiveProviderConfiguration(
      environment({ DISCOVERY_LIVE_PROVIDER_POLICY: policy }),
    );
    expect(configured.policy).toBe(policy);
  });

  it("allows free_only without paid keys and applies free defaults", () => {
    const configuration = parseLiveProviderConfiguration(
      environment({
        DISCOVERY_LIVE_PROVIDER_POLICY: "free_only",
        DISCOVERY_TAVILY_API_KEY: undefined,
        DISCOVERY_BRAVE_API_KEY: undefined,
      }),
    );
    expect(configuration.policy).toBe("free_only");
    expect(configuration.usefulCoverage).toEqual({
      minimumAcceptedResults: 5,
      minimumUniqueDomains: 3,
      maximumDuplicateRatio: 0.7,
      minimumRelevantResultRatio: 0.4,
    });
    expect(configuration.budgets.searxngRequests).toBe(4);
    expect(configuration.budgets.duckDuckGoRequests).toBe(3);
    expect(configuration.budgets.startpageRequests).toBe(3);
  });

  it("parses bounded live configuration and excludes secrets from its fingerprint", () => {
    const configuration = parseLiveProviderConfiguration(environment());
    expect(configuration.mode).toBe("live_search");
    expect(configuration.http).toEqual({ timeoutMs: 15000, maxAttempts: 2, concurrency: 3 });
    const fingerprint = publicConfigurationFingerprint(configuration);
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprint).not.toContain("fake-tavily-key");
    expect(JSON.stringify({ fingerprint })).not.toContain("fake-brave-key");
  });

  it.each([
    [{ DISCOVERY_PROVIDER_MODE: "automatic" }, "LIVE_PROVIDER_MODE_INVALID"],
    [{ DISCOVERY_LIVE_PROVIDER_POLICY: "automatic" }, "LIVE_PROVIDER_POLICY_INVALID"],
    [{ DISCOVERY_LIVE_PROVIDERS: "unknown" }, "LIVE_PROVIDER_UNKNOWN"],
    [{ DISCOVERY_TAVILY_API_KEY: undefined }, "TAVILY_API_KEY_MISSING"],
    [{ DISCOVERY_BRAVE_API_KEY: undefined }, "BRAVE_API_KEY_MISSING"],
    [{ DISCOVERY_HTTP_TIMEOUT_MS: "0" }, "FREE_SEARCH_TIMEOUT_INVALID"],
    [{ DISCOVERY_HTTP_MAX_ATTEMPTS: "4" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_HTTP_CONCURRENCY: "6" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_TAVILY_SEARCH_DEPTH: "advanced" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_BROAD_PROVIDER_STRATEGY: "random" }, "LIVE_PROVIDER_STRATEGY_INVALID"],
    [{ DISCOVERY_SEARXNG_URL: "file:///tmp/search" }, "SEARXNG_URL_INVALID"],
    [{ DISCOVERY_FREE_SEARCH_MIN_RESULTS: "-1" }, "FREE_SEARCH_COVERAGE_THRESHOLD_INVALID"],
    [{ DISCOVERY_FREE_SEARCH_MAX_DUPLICATE_RATIO: "2" }, "FREE_SEARCH_COVERAGE_THRESHOLD_INVALID"],
    [{ DISCOVERY_DDG_MAX_REQUESTS_PER_RUN: "0" }, "FREE_SEARCH_BUDGET_INVALID"],
    [{ DISCOVERY_FREE_SEARCH_MAX_HTML_BYTES: "1024" }, "FREE_SEARCH_RESPONSE_LIMIT_INVALID"],
  ] as const)("rejects invalid configuration %#", (overrides, code) => {
    expectConfigurationCode(overrides, code);
  });
});
