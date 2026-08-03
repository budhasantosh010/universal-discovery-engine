import { describe, expect, it, vi } from "vitest";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import { SearchResultsArtifactV2Schema } from "../../src/contracts/index.js";
import { createLiveDiscoveryContext, runDiscovery } from "../../src/runner/index.js";
import { fetchInputUrl } from "../fetch-helpers.js";
import { baseRequest, fixedClock } from "../helpers.js";

function configuration(overrides: Record<string, string | undefined> = {}) {
  return parseLiveProviderConfiguration(
    {
      DISCOVERY_PROVIDER_MODE: "live_search",
      DISCOVERY_LIVE_PROVIDER_POLICY: "paid_deep",
      DISCOVERY_LIVE_PROVIDERS:
        "hacker_news_algolia,hacker_news_firebase,tavily_search,brave_web_search",
      DISCOVERY_TAVILY_API_KEY: "fake-tavily-secret",
      DISCOVERY_BRAVE_API_KEY: "fake-brave-secret",
      DISCOVERY_HTTP_TIMEOUT_MS: "1000",
      DISCOVERY_HTTP_MAX_ATTEMPTS: "2",
      DISCOVERY_HTTP_CONCURRENCY: "3",
      DISCOVERY_LIVE_MAX_QUERIES: "4",
      DISCOVERY_MAX_RESULTS_PER_PROVIDER: "3",
      DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN: "4",
      DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN: "8",
      DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN: "3",
      DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN: "3",
      DISCOVERY_TAVILY_SEARCH_DEPTH: "basic",
      DISCOVERY_BROAD_PROVIDER_STRATEGY: "fanout",
      ...overrides,
    },
    "live_search",
  );
}

function successFetch(): typeof fetch {
  return vi.fn<typeof fetch>().mockImplementation((input) => {
    const url = fetchInputUrl(input);
    if (url.includes("hn.algolia.com")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            hits: [
              {
                objectID: "101",
                title: "Ask HN: editing workflow",
                story_text: "Teams still use manual rough cuts.",
                url: "https://example.com/hn-editing",
                author: "founder",
                created_at: "2026-08-01T00:00:00.000Z",
                _tags: ["story"],
              },
            ],
          }),
        ),
      );
    }
    if (url.includes("hacker-news.firebaseio.com")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 101,
            type: "story",
            title: "Ask HN: editing workflow",
            url: "https://example.com/hn-editing",
            by: "founder",
            score: 20,
            descendants: 5,
            time: 1_754_006_400,
          }),
        ),
      );
    }
    if (url.includes("api.tavily.com")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                title: "Video editing team",
                url: "https://example.com/shared-result",
                content: "The company describes a manual post-production workflow.",
                score: 0.91,
              },
            ],
            usage: { credits: 1 },
            request_id: "tavily-live-test",
          }),
        ),
      );
    }
    if (url.includes("api.search.brave.com")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            web: {
              results: [
                {
                  title: "Video editing team",
                  url: "https://example.com/shared-result",
                  description: "The company describes a manual post-production workflow.",
                },
              ],
            },
          }),
        ),
      );
    }
    return Promise.reject(new Error("unexpected URL"));
  });
}

describe("live discovery runner", () => {
  it("routes live providers, enriches HN, deduplicates broad results, and preserves V2", async () => {
    const context = createLiveDiscoveryContext(configuration(), fixedClock, {
      fetchImplementation: successFetch(),
      delay: () => Promise.resolve(),
    });
    const result = await runDiscovery(
      baseRequest({ providerPreference: "paid_allowed", discoveryMode: "balanced" }),
      context,
    );
    expect(SearchResultsArtifactV2Schema.parse(result.artifact)).toStrictEqual(result.artifact);
    expect(result.artifact.summary.providersUsed).toContain("hacker_news_algolia");
    expect(result.artifact.summary.providersUsed).toContain("hacker_news_firebase");
    expect(result.artifact.summary.providersUsed).toContain("tavily_search");
    expect(result.artifact.summary.providersUsed).toContain("brave_web_search");
    expect(result.artifact.summary.providersUsed).not.toContain("fixture_search_provider");
    expect(result.artifact.summary.paidCreditsUsed).toBeGreaterThan(0);
    expect(
      result.artifact.results.filter((item) => item.url === "https://example.com/shared-result"),
    ).toHaveLength(1);
    expect(result.artifact.coverage.confidenceLimitations).toContain(
      "Search snippets only; full page bodies were not crawled or deeply extracted.",
    );
    expect(
      result.artifact.warnings.some((warning) => warning.includes("Brave request usage")),
    ).toBe(true);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("fake-tavily-secret");
    expect(serialized).not.toContain("fake-brave-secret");
  });

  it("falls back from Tavily failure to Brave and reports partial coverage", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("api.tavily.com")) {
        return Promise.resolve(new Response("{}", { status: 503 }));
      }
      if (url.includes("api.search.brave.com")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              web: {
                results: [
                  {
                    title: "Fallback result",
                    url: "https://example.com/fallback",
                    description: "Brave returned a valid result.",
                  },
                ],
              },
            }),
          ),
        );
      }
      return Promise.reject(new Error("unexpected URL"));
    });
    const context = createLiveDiscoveryContext(
      configuration({
        DISCOVERY_LIVE_PROVIDERS: "tavily_search,brave_web_search",
        DISCOVERY_BROAD_PROVIDER_STRATEGY: "tavily_first",
      }),
      fixedClock,
      { fetchImplementation, delay: () => Promise.resolve() },
    );
    const result = await runDiscovery(
      baseRequest({ providerPreference: "paid_allowed", discoveryMode: "balanced" }),
      context,
    );
    expect(result.artifact.results.some((item) => item.providerId === "brave_web_search")).toBe(
      true,
    );
    expect(
      result.artifact.providerBreakdown.some(
        (row) => row.providerId === "tavily_search" && row.errors > 0,
      ),
    ).toBe(true);
    expect(result.artifact.warnings).toContain(
      "Live discovery completed with partial provider coverage.",
    );
  });

  it("fails honestly when every attempted live provider fails", async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("{}", { status: 503 }));
    const context = createLiveDiscoveryContext(
      configuration({
        DISCOVERY_LIVE_PROVIDERS: "tavily_search,brave_web_search",
        DISCOVERY_BROAD_PROVIDER_STRATEGY: "fanout",
      }),
      fixedClock,
      { fetchImplementation, delay: () => Promise.resolve() },
    );
    await expect(
      runDiscovery(
        baseRequest({ providerPreference: "paid_allowed", discoveryMode: "balanced" }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "LIVE_DISCOVERY_ALL_PROVIDERS_FAILED",
    });
  });
});
