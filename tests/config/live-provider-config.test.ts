import { describe, expect, it } from "vitest";
import {
  LiveProviderConfigurationError,
  parseLiveProviderConfiguration,
  publicConfigurationFingerprint,
} from "../../src/config/index.js";

function environment(overrides: Record<string, string | undefined> = {}) {
  return {
    DISCOVERY_PROVIDER_MODE: "live_search",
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

describe("live provider configuration", () => {
  it("keeps fixture mode as the default and does not require paid keys", () => {
    const configuration = parseLiveProviderConfiguration({});
    expect(configuration.mode).toBe("fixture_only");
    expect(configuration.tavily.apiKey).toBeUndefined();
    expect(configuration.brave.apiKey).toBeUndefined();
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
    [{ DISCOVERY_LIVE_PROVIDERS: "unknown" }, "LIVE_PROVIDER_UNKNOWN"],
    [{ DISCOVERY_TAVILY_API_KEY: undefined }, "TAVILY_API_KEY_MISSING"],
    [{ DISCOVERY_BRAVE_API_KEY: undefined }, "BRAVE_API_KEY_MISSING"],
    [{ DISCOVERY_HTTP_TIMEOUT_MS: "0" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_HTTP_MAX_ATTEMPTS: "4" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_HTTP_CONCURRENCY: "6" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_TAVILY_SEARCH_DEPTH: "advanced" }, "LIVE_PROVIDER_BUDGET_INVALID"],
    [{ DISCOVERY_BROAD_PROVIDER_STRATEGY: "random" }, "LIVE_PROVIDER_STRATEGY_INVALID"],
  ] as const)("rejects invalid configuration %#", (overrides, code) => {
    try {
      parseLiveProviderConfiguration(environment(overrides));
      throw new Error("expected configuration failure");
    } catch (error) {
      expect(error).toBeInstanceOf(LiveProviderConfigurationError);
      expect((error as LiveProviderConfigurationError).code).toBe(code);
      expect(String(error)).not.toContain("fake-tavily-key");
      expect(String(error)).not.toContain("fake-brave-key");
    }
  });
});
