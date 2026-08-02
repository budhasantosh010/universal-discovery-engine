import { describe, expect, it, vi } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import { LiveProviderExecutionStore } from "../../src/execution/index.js";
import { ProviderHttpClient } from "../../src/http/index.js";
import { LiveProviderBudget } from "../../src/providers/index.js";
import { fetchBodyText } from "../fetch-helpers.js";
import {
  TavilyClient,
  TavilySearchProvider,
  createTavilySearchRequest,
} from "../../src/providers/tavily/index.js";

const fakeKey = "fake-tavily-key-never-log";

function plan(): SearchExecutionPlanV1 {
  return {
    id: "plan_tavily_1",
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
    geography: { country: "United States" },
    negative: false,
  };
}

function budget() {
  return new LiveProviderBudget(
    parseLiveProviderConfiguration({
      DISCOVERY_PROVIDER_MODE: "fixture_only",
      DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN: "3",
    }),
  );
}

describe("Tavily search provider", () => {
  it("builds a basic-only, no-answer, no-raw-content request", () => {
    expect(createTavilySearchRequest(plan(), 8)).toEqual({
      query: "video editing workflow pain",
      search_depth: "basic",
      topic: "general",
      max_results: 8,
      include_answer: false,
      include_raw_content: false,
      include_images: false,
      auto_parameters: false,
      include_usage: true,
      country: "united states",
    });
    expect(createTavilySearchRequest({ ...plan(), geography: { country: "US" } }, 8).country).toBe(
      "united states",
    );
  });

  it("adds the bearer header, validates the response, and records returned credits", async () => {
    let capturedHeaders: ConstructorParameters<typeof Headers>[0] | undefined;
    let capturedBody = "";
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      capturedHeaders = init?.headers;
      capturedBody = fetchBodyText(init?.body);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                title: "Editing workflow",
                url: "https://example.com/editing",
                content: "Teams describe manual editing delays.",
                score: 0.9,
              },
            ],
            usage: { credits: 1 },
            request_id: "tavily-request-1",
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
    const provider = new TavilySearchProvider(
      new TavilyClient(http, budget(), fakeKey, 8),
      executions,
      () => "2026-08-02T00:00:00.000Z",
    );
    const results = await provider.search({ plan: plan() });
    expect(new Headers(capturedHeaders).get("Authorization")).toBe(`Bearer ${fakeKey}`);
    expect(JSON.parse(capturedBody)).toMatchObject({
      search_depth: "basic",
      auto_parameters: false,
      include_answer: false,
      include_raw_content: false,
    });
    expect(results[0]).toMatchObject({
      providerId: "tavily_search",
      providerCategory: "paid",
      url: "https://example.com/editing",
    });
    expect(executions.list()[0]?.providerUsage?.tavilyCredits).toBe(1);
    expect(JSON.stringify(executions.list())).not.toContain(fakeKey);
    expect(JSON.stringify(executions.warnings())).not.toContain(fakeKey);
  });
});
