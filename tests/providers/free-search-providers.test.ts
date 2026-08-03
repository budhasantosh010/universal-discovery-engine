import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import {
  parseDuckDuckGoHtml,
  parseStartpageHtml,
  ProviderError,
  unwrapDuckDuckGoUrl,
} from "../../src/providers/index.js";
import { createLiveDiscoveryContext } from "../../src/runner/index.js";
import { fixedClock } from "../helpers.js";

function plan(overrides: Partial<SearchExecutionPlanV1> = {}): SearchExecutionPlanV1 {
  return {
    id: "plan_free_1",
    requestId: "req_free_1",
    subproblemId: "sub_free_1",
    discoveryGoal: "Find video editing operations teams",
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
    ...overrides,
  };
}

async function fixture(provider: "duckduckgo" | "startpage", name: string): Promise<string> {
  return await readFile(resolve("tests", "fixtures", provider, `${name}.html`), "utf8");
}

function jsonResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "application/json" } });
}

function expectProviderErrorCode(run: () => unknown, code: string): void {
  try {
    run();
    throw new Error("Expected provider error.");
  } catch (error) {
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).code).toBe(code);
  }
}

describe("DuckDuckGo HTML provider parsing", () => {
  it("extracts organic results, snippets, and unwraps uddg redirects", async () => {
    const results = parseDuckDuckGoHtml(await fixture("duckduckgo", "normal"));
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      title: "Video editing workflow guide",
      url: "https://example.com/guide?utm_source=test",
      snippet: "A practical video editing workflow for production teams.",
    });
    expect(unwrapDuckDuckGoUrl("javascript:alert(1)")).toBeUndefined();
    expect(unwrapDuckDuckGoUrl("//duckduckgo.com/settings")).toBeUndefined();
  });

  it("distinguishes challenge, zero results, and schema drift", async () => {
    const challenge = await fixture("duckduckgo", "challenge");
    const empty = await fixture("duckduckgo", "empty");
    const drift = await fixture("duckduckgo", "drift");
    expectProviderErrorCode(() => parseDuckDuckGoHtml(challenge), "DDG_CHALLENGE_DETECTED");
    expect(parseDuckDuckGoHtml(empty)).toEqual([]);
    expectProviderErrorCode(() => parseDuckDuckGoHtml(drift), "DDG_SCHEMA_DRIFT");
  });
});

describe("Startpage HTML provider parsing", () => {
  it("uses tolerant semantic selectors and strips script/style noise", async () => {
    const results = parseStartpageHtml(await fixture("startpage", "normal"));
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      title: "AI video editing operations",
      url: "https://example.net/editing?utm_medium=test",
      snippet: "A workflow for reducing post-production delays.",
    });
    expect(JSON.stringify(results)).not.toContain("secretNoise");
  });

  it("distinguishes challenge, zero results, and schema drift", async () => {
    const challenge = await fixture("startpage", "challenge");
    const empty = await fixture("startpage", "empty");
    const drift = await fixture("startpage", "drift");
    expectProviderErrorCode(() => parseStartpageHtml(challenge), "STARTPAGE_CHALLENGE_DETECTED");
    expect(parseStartpageHtml(empty)).toEqual([]);
    expectProviderErrorCode(() => parseStartpageHtml(drift), "STARTPAGE_SCHEMA_DRIFT");
  });
});

describe("SearXNG provider", () => {
  function context(fetchImplementation: typeof fetch, overrides: Record<string, string> = {}) {
    const configuration = parseLiveProviderConfiguration(
      {
        DISCOVERY_PROVIDER_MODE: "live_search",
        DISCOVERY_LIVE_PROVIDER_POLICY: "free_only",
        DISCOVERY_LIVE_PROVIDERS: "searxng_search",
        DISCOVERY_SEARXNG_URL: "https://search.example.test",
        DISCOVERY_HTTP_MAX_ATTEMPTS: "1",
        DISCOVERY_SEARXNG_MAX_REQUESTS_PER_RUN: "1",
        DISCOVERY_MAX_RESULTS_PER_PROVIDER: "3",
        ...overrides,
      },
      "live_search",
    );
    return createLiveDiscoveryContext(configuration, fixedClock, {
      fetchImplementation,
      delay: () => Promise.resolve(),
    });
  }

  it("normalizes valid JSON, parseable dates, invalid URLs, and zero results", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(
        JSON.stringify({
          results: [
            {
              title: "Editing workflow",
              url: "https://example.com/workflow",
              content: "Video editing process",
              engines: ["bing"],
              publishedDate: "2026-08-01T00:00:00Z",
            },
            { title: "Invalid", url: "javascript:alert(1)" },
          ],
        }),
      ),
    );
    const provider = context(fetchImplementation).providers.get("searxng_search");
    expect(provider).toBeDefined();
    const results = await provider?.search({ plan: plan() });
    expect(results).toHaveLength(1);
    expect(results?.[0]).toMatchObject({
      providerId: "searxng_search",
      providerCategory: "free",
      publishedAt: "2026-08-01T00:00:00.000Z",
    });

    const zeroFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse('{"results":[]}'));
    const zeroProvider = context(zeroFetch).providers.get("searxng_search");
    expect(await zeroProvider?.search({ plan: plan() })).toEqual([]);
  });

  it.each([
    ["not-json", 200, "SEARXNG_INVALID_JSON"],
    ["{}", 200, "SEARXNG_SCHEMA_DRIFT"],
    ["{}", 429, "SEARXNG_RATE_LIMITED"],
  ] as const)("classifies invalid response %#", async (body, status, code) => {
    const provider = context(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(body, status)),
    ).providers.get("searxng_search");
    await expect(provider?.search({ plan: plan() })).rejects.toMatchObject({ code });
  });

  it("enforces response size and request budget", async () => {
    const largeBody = JSON.stringify({ results: [], padding: "x".repeat(70_000) });
    const tooLargeProvider = context(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(largeBody)),
      { DISCOVERY_FREE_SEARCH_MAX_JSON_BYTES: "65536" },
    ).providers.get("searxng_search");
    await expect(tooLargeProvider?.search({ plan: plan() })).rejects.toMatchObject({
      code: "FREE_SEARCH_RESPONSE_TOO_LARGE",
    });

    const provider = context(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse('{"results":[]}')),
    ).providers.get("searxng_search");
    await provider?.search({ plan: plan() });
    await expect(provider?.search({ plan: plan({ id: "plan_free_2" }) })).rejects.toMatchObject({
      code: "LIVE_PROVIDER_BUDGET_EXHAUSTED",
    });
  });

  it("does not leak raw bodies into provider errors", async () => {
    const secretMarker = "private-response-marker";
    const provider = context(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(`${secretMarker} not-json`)),
    ).providers.get("searxng_search");
    let failure: unknown;
    try {
      await provider?.search({ plan: plan() });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(ProviderError);
    expect(JSON.stringify(failure)).not.toContain(secretMarker);
  });
});
