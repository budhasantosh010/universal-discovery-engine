import { describe, expect, it, vi } from "vitest";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";
import { parseLiveProviderConfiguration } from "../../src/config/index.js";
import { LiveProviderExecutionStore } from "../../src/execution/index.js";
import { ProviderHttpClient } from "../../src/http/index.js";
import {
  HackerNewsAlgoliaClient,
  HackerNewsAlgoliaProvider,
  HackerNewsFirebaseClient,
  applyHackerNewsItemEnrichment,
  normalizeHackerNewsHit,
  stripHackerNewsHtml,
} from "../../src/providers/hacker-news/index.js";
import { LiveProviderBudget } from "../../src/providers/index.js";
import { fetchInputUrl } from "../fetch-helpers.js";

function plan(overrides: Partial<SearchExecutionPlanV1> = {}): SearchExecutionPlanV1 {
  return {
    id: "plan_hn_1",
    requestId: "req_hn_1",
    subproblemId: "sub_hn_1",
    discoveryGoal: "customer_opportunities",
    query: "Ask HN video editing workflow pain",
    sourceZone: "forums_communities",
    searchMethod: "keyword_search",
    signalIntent: "direct_purchase",
    searchDepth: "standard",
    providerPreference: "free_first",
    domainPackIds: ["content-production"],
    maximumResults: 3,
    stopPolicy: { maximumQueries: 4, maximumResults: 8, maximumExpansionDepth: 0 },
    negative: false,
    ...overrides,
  };
}

function configuration() {
  return parseLiveProviderConfiguration({
    DISCOVERY_PROVIDER_MODE: "fixture_only",
    DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN: "4",
    DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN: "8",
  });
}

function http(fetchImplementation: typeof fetch) {
  return new ProviderHttpClient({
    timeoutMs: 1000,
    maxAttempts: 2,
    concurrency: 3,
    fetchImplementation,
    delay: () => Promise.resolve(),
  });
}

describe("Hacker News providers", () => {
  it("removes HTML, script/style content, controls, and excessive whitespace", () => {
    expect(
      stripHackerNewsHtml(
        "<style>.x{}</style><script>alert(1)</script><p>Hello &amp; <b>world</b></p>\u0007",
      ),
    ).toBe("Hello & world");
  });

  it("normalizes stories with fallback discussion URLs", () => {
    const result = normalizeHackerNewsHit(
      {
        objectID: "123",
        title: "Editing pain",
        story_text: "<p>Manual rough cuts</p>",
        author: "founder",
        created_at: "2026-08-01T00:00:00.000Z",
        url: null,
        comment_text: null,
        story_title: null,
        story_url: null,
        story_id: null,
        points: 10,
        num_comments: 4,
      },
      plan(),
      "2026-08-02T00:00:00.000Z",
    );
    expect(result?.url).toBe("https://news.ycombinator.com/item?id=123");
    expect(result?.snippet).toBe("Manual rough cuts");
    expect(result?.providerCategory).toBe("free");
  });

  it("normalizes comments to their HN discussion without merging comment text", () => {
    const result = normalizeHackerNewsHit(
      {
        objectID: "456",
        comment_text: "<p>We still edit manually</p>",
        story_title: "Video production tools",
        story_id: 123,
        title: null,
        url: null,
        story_text: null,
        story_url: null,
        created_at: null,
        author: "operator",
        points: null,
        num_comments: null,
        _tags: ["comment"],
      },
      plan({ sourceZone: "deep_comments" }),
      "2026-08-02T00:00:00.000Z",
    );
    expect(result?.title).toBe("Comment on Video production tools");
    expect(result?.url).toBe("https://news.ycombinator.com/item?id=123");
    expect(result?.sourceZone).toBe("deep_comments");
  });

  it("uses search_by_date, first page, bounded hits, and supported tags for fresh plans", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{"hits":[]}', {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const client = new HackerNewsAlgoliaClient(
      http(fetchImplementation),
      new LiveProviderBudget(configuration()),
      8,
    );
    const result = await client.search(plan());
    const calledUrl = fetchInputUrl(fetchImplementation.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("/search_by_date?");
    expect(calledUrl).toContain("page=0");
    expect(calledUrl).toContain("hitsPerPage=3");
    expect(calledUrl).toContain("tags=ask_hn");
    expect(result.endpoint).toBe("search_by_date");
  });

  it("uses relevance-first search for general relevance plans", async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('{"hits":[]}'));
    const client = new HackerNewsAlgoliaClient(
      http(fetchImplementation),
      new LiveProviderBudget(configuration()),
      8,
    );
    await client.search(plan({ signalIntent: "general_relevance", query: "video editing" }));
    const calledUrl = fetchInputUrl(fetchImplementation.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("/search?");
    expect(calledUrl).not.toContain("tags=");
  });

  it("skips deleted Firebase items and records safe supporting telemetry", async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('{"id":123,"type":"story","deleted":true,"title":"removed"}', { status: 200 }),
      );
    const executions = new LiveProviderExecutionStore();
    const client = new HackerNewsFirebaseClient(
      http(fetchImplementation),
      new LiveProviderBudget(configuration()),
      executions,
    );
    await expect(client.getItem(123, plan())).resolves.toBeNull();
    expect(executions.list()[0]).toMatchObject({
      providerId: "hacker_news_firebase",
      success: true,
      resultsAccepted: 0,
    });
  });

  it("applies canonical Firebase fields without traversing children", () => {
    const enriched = applyHackerNewsItemEnrichment(
      { objectID: "123", title: "Old", url: null },
      {
        id: 123,
        type: "story",
        title: "Canonical title",
        url: "https://example.com/story",
        by: "author",
        score: 42,
        descendants: 7,
        time: 1_754_006_400,
      },
    );
    expect(enriched).toMatchObject({
      title: "Canonical title",
      url: "https://example.com/story",
      author: "author",
      points: 42,
      num_comments: 7,
    });
    expect(enriched).not.toHaveProperty("kids");
  });

  it("preserves Algolia results when Firebase enrichment fails", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          hits: [
            {
              objectID: "123",
              title: "Editing pain",
              story_text: "Manual work",
              url: "https://example.com/editing",
              author: "founder",
              created_at: "2026-08-01T00:00:00.000Z",
              _tags: ["story"],
            },
          ],
        }),
      ),
    );
    const executions = new LiveProviderExecutionStore();
    const algolia = new HackerNewsAlgoliaClient(
      http(fetchImplementation),
      new LiveProviderBudget(configuration()),
      8,
    );
    const firebase = {
      getItem: vi.fn().mockResolvedValue(null),
    } as unknown as HackerNewsFirebaseClient;
    const provider = new HackerNewsAlgoliaProvider(
      algolia,
      firebase,
      executions,
      () => "2026-08-02T00:00:00.000Z",
    );
    const results = await provider.search({ plan: plan() });
    expect(results).toHaveLength(1);
    expect(results[0]?.title).toBe("Editing pain");
    expect(executions.list().some((record) => record.providerId === "hacker_news_algolia")).toBe(
      true,
    );
  });
});
