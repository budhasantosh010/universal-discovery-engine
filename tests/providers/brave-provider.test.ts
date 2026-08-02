import { describe, expect, it, vi } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import { LiveProviderExecutionStore } from "../../src/execution/index.js";
import { ProviderHttpClient } from "../../src/http/index.js";
import {
  BraveClient,
  BraveWebSearchProvider,
  createBraveSearchUrl,
  normalizeBraveResults,
  validateBraveQuery,
} from "../../src/providers/brave/index.js";
import { LiveProviderBudget, ProviderError } from "../../src/providers/index.js";

const fakeKey = "fake-brave-key-never-log";

function plan(overrides: Partial<SearchExecutionPlanV1> = {}): SearchExecutionPlanV1 {
  return {
    id: "plan_brave_1",
    requestId: "req_1",
    subproblemId: "sub_1",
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
    geography: { country: "US" },
    languages: ["en"],
    negative: false,
    ...overrides,
  };
}

function budget() {
  return new LiveProviderBudget(
    parseLiveProviderConfiguration({
      DISCOVERY_PROVIDER_MODE: "fixture_only",
      DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN: "3",
    }),
  );
}

describe("Brave web search provider", () => {
  it("validates documented query limits", () => {
    expect(() => validateBraveQuery("")).toThrow(ProviderError);
    expect(() => validateBraveQuery("x".repeat(401))).toThrow(ProviderError);
    expect(() => validateBraveQuery(Array.from({ length: 51 }, () => "word").join(" "))).toThrow(
      ProviderError,
    );
    expect(() => validateBraveQuery("valid query")).not.toThrow();
  });

  it("builds a web-only URL with bounded count and explicit geo/language", () => {
    const url = new URL(createBraveSearchUrl(plan(), 8));
    expect(url.pathname).toBe("/res/v1/web/search");
    expect(url.searchParams.get("q")).toBe("video editing workflow pain");
    expect(url.searchParams.get("count")).toBe("8");
    expect(url.searchParams.get("country")).toBe("US");
    expect(url.searchParams.get("search_lang")).toBe("en");
    expect(url.searchParams.get("safesearch")).toBe("moderate");
  });

  it("uses only web results and does not invent relative publication dates", () => {
    const results = normalizeBraveResults(
      {
        web: {
          results: [
            {
              title: "Editing workflow",
              url: "https://example.com/editing",
              description: "Manual editing delays",
              age: "2 days ago",
            },
          ],
        },
      },
      plan(),
      "2026-08-02T00:00:00.000Z",
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.publishedAt).toBeUndefined();
    expect(normalizeBraveResults({}, plan(), "2026-08-02T00:00:00.000Z")).toEqual([]);
  });

  it("adds the subscription token without leaking it into telemetry", async () => {
    let capturedHeaders: ConstructorParameters<typeof Headers>[0] | undefined;
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      capturedHeaders = init?.headers;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            web: {
              results: [
                {
                  title: "Editing workflow",
                  url: "https://example.com/editing",
                  description: "Manual editing delays",
                  age: "2026-08-01T00:00:00.000Z",
                },
              ],
            },
          }),
        ),
      );
    });
    const http = new ProviderHttpClient({
      timeoutMs: 1000,
      maxAttempts: 2,
      concurrency: 2,
      fetchImplementation,
      delay: () => Promise.resolve(),
    });
    const executions = new LiveProviderExecutionStore();
    const provider = new BraveWebSearchProvider(
      new BraveClient(http, budget(), fakeKey, 8),
      executions,
      () => "2026-08-02T00:00:00.000Z",
    );
    const results = await provider.search({ plan: plan() });
    expect(new Headers(capturedHeaders).get("X-Subscription-Token")).toBe(fakeKey);
    expect(results[0]).toMatchObject({
      providerId: "brave_web_search",
      providerCategory: "paid",
      publishedAt: "2026-08-01T00:00:00.000Z",
    });
    expect(executions.list()[0]?.providerUsage?.braveRequests).toBe(1);
    expect(JSON.stringify(executions.list())).not.toContain(fakeKey);
  });
});
