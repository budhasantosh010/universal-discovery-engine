import { describe, expect, it } from "vitest";
import { runDiscovery } from "../../src/runner/index.js";
import {
  buildCommunitySourcePlan,
  planCommunityQueries,
  planSubredditTargets,
  parseSourceAdapterConfiguration,
  SourceAdapterConfigurationError,
  SourceAdapterRegistry,
  SOURCE_ADAPTER_REGISTRY_VERSION,
} from "../../src/source-adapters/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

function communityConfiguration(environment: Record<string, string> = {}) {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "community",
    ...environment,
  });
}

describe("C1-J.2 Reddit configuration and registry", () => {
  it("keeps community opt-in and accepts hiring + community without changing the off default", () => {
    expect(parseSourceAdapterConfiguration({}).mode).toBe("none");
    expect(
      parseSourceAdapterConfiguration({
        DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
        DISCOVERY_SOURCE_FAMILIES: "hiring,community",
      }).sourceFamilies,
    ).toEqual(["hiring", "community"]);
  });

  it("loads the frozen Reddit defaults and validates quick/default/deep", () => {
    const defaults = communityConfiguration();
    expect(defaults.reddit).toMatchObject({
      enabled: true,
      depth: "default",
      maximumQueries: 4,
      maximumDiscoveredSubreddits: 8,
      maximumSelectedSubreddits: 5,
      maximumThreads: 50,
      maximumThreadsDrilledQuick: 3,
      maximumThreadsDrilledDefault: 5,
      maximumThreadsDrilledDeep: 8,
      maximumCommentsPerThread: 10,
      maximumTotalComments: 80,
      rssTimeoutMs: 15_000,
      listingTimeoutMs: 15_000,
      commentTimeoutMs: 12_000,
      enrichBudgetMs: 45_000,
      maximumConcurrency: 4,
      maximumDomainConcurrency: 2,
      maximumRssResponseBytes: 2_097_152,
      maximumHtmlResponseBytes: 4_194_304,
      arcticEnabled: true,
      arcticTimeoutMs: 15_000,
      arcticBatchSize: 50,
      arcticMaximumBatches: 3,
      arcticPaceMs: 400,
      arcticCacheMaximum: 4096,
      relevanceFloor: 0.2,
      contentSafetyFilter: true,
    });
    for (const depth of ["quick", "default", "deep"] as const) {
      expect(communityConfiguration({ DISCOVERY_REDDIT_DEPTH: depth }).reddit.depth).toBe(depth);
    }
  });

  it.each([
    ["DISCOVERY_REDDIT_DEPTH", "huge"],
    ["DISCOVERY_REDDIT_MAX_QUERIES", "9"],
    ["DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS", "21"],
    ["DISCOVERY_REDDIT_MAX_THREADS", "201"],
    ["DISCOVERY_REDDIT_MAX_TOTAL_COMMENTS", "151"],
    ["DISCOVERY_REDDIT_RSS_TIMEOUT_MS", "999"],
    ["DISCOVERY_REDDIT_MAX_RSS_RESPONSE_BYTES", "100"],
    ["DISCOVERY_REDDIT_ARCTIC_BATCH_SIZE", "51"],
    ["DISCOVERY_REDDIT_ARCTIC_MAX_BATCHES", "4"],
    ["DISCOVERY_REDDIT_ARCTIC_PACE_MS", "399"],
    ["DISCOVERY_REDDIT_ARCTIC_CACHE_MAX", "4097"],
    ["DISCOVERY_REDDIT_RELEVANCE_FLOOR", "1.1"],
  ])("rejects invalid Reddit setting %s=%s", (key, value) => {
    expect(() => communityConfiguration({ [key]: value })).toThrowError(
      SourceAdapterConfigurationError,
    );
  });

  it("rejects impossible Reddit budget relationships", () => {
    expect(() =>
      communityConfiguration({
        DISCOVERY_REDDIT_MAX_DISCOVERED_SUBREDDITS: "4",
        DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS: "5",
      }),
    ).toThrow(/Selected subreddit budget/u);
    expect(() =>
      communityConfiguration({
        DISCOVERY_REDDIT_MAX_COMMENTS_PER_THREAD: "11",
        DISCOVERY_REDDIT_MAX_TOTAL_COMMENTS: "10",
      }),
    ).toThrow(/Per-thread Reddit comment limit/u);
    expect(() =>
      communityConfiguration({
        DISCOVERY_REDDIT_MAX_CONCURRENCY: "2",
        DISCOVERY_REDDIT_MAX_DOMAIN_CONCURRENCY: "3",
      }),
    ).toThrow(/domain concurrency/iu);
  });

  it("registers all four keyless Reddit routes with no authentication", () => {
    const registry = new SourceAdapterRegistry();
    expect(SOURCE_ADAPTER_REGISTRY_VERSION).toBe("c1-j2.0");
    const reddit = registry.listByFamily("community");
    expect(reddit.map((item) => item.adapterId)).toEqual([
      "reddit_rss_search",
      "reddit_shreddit_listing",
      "reddit_shreddit_comments",
      "reddit_arctic_score_backfill",
    ]);
    expect(reddit.every((item) => item.accessCategory === "keyless_free")).toBe(true);
    expect(reddit.every((item) => !item.authentication.required)).toBe(true);
  });
});

describe("deterministic community query and subreddit planning", () => {
  it("builds bounded stable semantic query families with mission concepts", () => {
    const request = baseRequest({
      requestId: "req_reddit_plan",
      description:
        "Find Salesforce implementation pain, alternatives, pricing complaints, and switching discussions.",
      subject: {
        type: "software",
        name: "Salesforce",
        description: "Salesforce CRM implementation workflow",
      },
    });
    const configuration = communityConfiguration({ DISCOVERY_REDDIT_MAX_QUERIES: "4" });
    const first = planCommunityQueries({
      request,
      configuration,
      now: new Date("2026-08-07T00:00:00.000Z"),
    });
    const second = planCommunityQueries({
      request,
      configuration,
      now: new Date("2026-08-07T00:00:00.000Z"),
    });
    expect(first).toStrictEqual(second);
    expect(first.filter((query) => query.selected)).toHaveLength(4);
    expect(first.map((query) => query.intent)).toEqual([
      "general_discussion",
      "pain",
      "workflow_friction",
      "alternatives",
      "switching",
      "recommendation",
      "implementation",
      "pricing",
      "support",
      "feature_demand",
    ]);
    expect(first.every((query) => query.sourceConcepts.length > 0)).toBe(true);
  });

  it("extracts explicit subreddits, exact entity homes, web-result and RSS-derived communities with caps", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const template = fixture.artifact.results[0];
    if (template === undefined) throw new Error("fixture result missing");
    const request = baseRequest({
      requestId: "req_subreddit_plan",
      description: "Research PostgreSQL pain in r/PostgreSQL and adjacent communities.",
      subject: { type: "technology", name: "PostgreSQL", description: "PostgreSQL database" },
    });
    const searchResults = {
      ...fixture.artifact,
      requestId: "req_subreddit_plan",
      results: [
        {
          ...template,
          id: "reddit_web",
          url: "https://www.reddit.com/r/database/comments/abc123/example/",
          normalizedUrl: "https://www.reddit.com/r/database/comments/abc123/example/",
          domain: "reddit.com",
        },
      ],
      summary: { ...fixture.artifact.summary, rawResults: 1, dedupedResults: 1 },
    };
    const planned = planSubredditTargets({
      request,
      searchResults,
      configuration: communityConfiguration({
        DISCOVERY_REDDIT_MAX_DISCOVERED_SUBREDDITS: "3",
        DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS: "3",
      }),
      rssThreads: [
        {
          postId: "rss1",
          title: "Postgres workflow",
          url: "https://www.reddit.com/r/devops/comments/rss1/",
          subreddit: "devops",
          queryIds: ["q"],
          queryIntents: ["pain"],
          queryTexts: ["PostgreSQL frustrating problems"],
          dedicated: false,
          dedicatedRelationshipConfidence: 0,
          dateConfidence: 1,
          relevanceScore: 0.8,
          redditLocalScore: 0.8,
          selectedForDrill: false,
          selectionReasons: [],
          contentSafetyExcluded: false,
          provenance: [
            {
              adapterId: "reddit_rss_search",
              method: "global_rss",
              observedAt: "2026-08-07T00:00:00.000Z",
              sourceUrl: "https://www.reddit.com/search.rss?q=postgres",
            },
          ],
          engagementObservations: [],
          limitations: [],
        },
      ],
    });
    expect(planned.candidates).toBeGreaterThanOrEqual(3);
    expect(planned.targets).toHaveLength(3);
    expect(planned.targets[0]).toMatchObject({ subreddit: "postgresql", dedicated: true });
    expect(planned.targets.some((target) => target.subreddit === "database")).toBe(true);
  });

  it("rejects malformed/path-traversal subreddit names and safety-excluded names", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const request = baseRequest({
      requestId: "req_bad_subreddits",
      description: "Research r/../admin and r/nsfw in a technical task.",
      subject: { type: "technology", name: "TypeScript", description: "TypeScript" },
    });
    const result = planSubredditTargets({
      request,
      searchResults: { ...fixture.artifact, requestId: "req_bad_subreddits", results: [] },
      configuration: communityConfiguration(),
    });
    expect(result.targets.some((target) => target.subreddit.includes(".."))).toBe(false);
    expect(result.targets.some((target) => target.subreddit.toLowerCase() === "nsfw")).toBe(false);
  });

  it("builds a complete community_source_plan.v1 with stable IDs and depth drill budgets", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const request = baseRequest({
      requestId: "req_plan_artifact",
      description: "Find TypeScript implementation complaints and recommendations in r/typescript.",
      subject: { type: "technology", name: "TypeScript", description: "TypeScript development" },
    });
    const configuration = communityConfiguration({ DISCOVERY_REDDIT_DEPTH: "deep" });
    const plan = buildCommunitySourcePlan({
      request,
      searchResults: { ...fixture.artifact, requestId: "req_plan_artifact" },
      configuration,
      now: new Date("2026-08-07T00:00:00.000Z"),
    });
    expect(plan.artifactKind).toBe("community_source_plan.v1");
    expect(plan.policy.maximumThreadsDrilled).toBe(8);
    expect(plan.summary.queriesSelected).toBeLessThanOrEqual(4);
    expect(plan.summary.subredditsSelected).toBeLessThanOrEqual(5);
  });
});
