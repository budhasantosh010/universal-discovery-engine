import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-non-null-assertion */
import { afterEach, describe, expect, it } from "vitest";
import { parseCliArguments } from "../../src/cli/arguments.js";
import {
  commentCollectionManifestOutputPath,
  communityCommentContextOutputPath,
  communityOutputDirectory,
  communitySignalsOutputPath,
  communitySourcePlanOutputPath,
  communitySourceTelemetryOutputPath,
  communityThreadContextOutputPath,
  runDiscoveryFromFile,
  threadManifestOutputPath,
} from "../../src/cli/run-discovery.js";
import { runDiscovery } from "../../src/runner/index.js";
import {
  runSelectedCommunitySourceAdapters,
  validateCommunityArtifactSet,
  type CommunitySourceRunnerDependencies,
  type RedditThreadCandidate,
} from "../../src/source-adapters/index.js";
import { parseSourceAdapterConfiguration } from "../../src/source-adapters/config/source-adapter-config.js";
import { baseRequest, createTestContext } from "../helpers.js";

const tempPaths: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempPaths.splice(0).map(async (path) => await rm(path, { recursive: true, force: true })),
  );
});

const observedAt = "2026-08-07T12:00:00.000Z";

function candidate(
  input: Partial<RedditThreadCandidate> & { id: string; title: string; url?: string },
): RedditThreadCandidate {
  const { id, title, url, ...overrides } = input;
  return {
    postId: id,
    title,
    body: "TypeScript setup is frustrating and we are switching from an old tool to an alternative.",
    author: "public_user",
    url: url ?? `https://www.reddit.com/r/typescript/comments/${id}/`,
    subreddit: "typescript",
    createdAt: "2026-08-07T10:00:00.000Z",
    queryIds: ["q_fixture"],
    queryIntents: ["pain", "switching"],
    queryTexts: ["TypeScript frustrating problems"],
    dedicated: true,
    dedicatedRelationshipConfidence: 1,
    dateConfidence: 1,
    relevanceScore: 0.9,
    redditLocalScore: 0.9,
    selectedForDrill: false,
    selectionReasons: ["fixture"],
    contentSafetyExcluded: false,
    provenance: [
      {
        adapterId: "reddit_rss_search",
        method: "global_rss",
        observedAt,
        sourceUrl: "https://www.reddit.com/search.rss?q=typescript",
      },
    ],
    engagementObservations: [],
    limitations: [],
    ...overrides,
  };
}

function configuration(extra: Record<string, string> = {}) {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "community",
    DISCOVERY_REDDIT_MAX_QUERIES: "1",
    DISCOVERY_REDDIT_MAX_DISCOVERED_SUBREDDITS: "2",
    DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS: "2",
    DISCOVERY_REDDIT_MAX_THREADS: "5",
    DISCOVERY_REDDIT_MAX_THREADS_DRILLED_DEFAULT: "2",
    DISCOVERY_REDDIT_MAX_TOTAL_COMMENTS: "4",
    DISCOVERY_REDDIT_MAX_COMMENTS_PER_THREAD: "2",
    ...extra,
  });
}

function successfulDependencies(): CommunitySourceRunnerDependencies {
  return {
    now: () => new Date(observedAt),
    fetchRss: async (input) => {
      const thread = candidate({ id: "abc123", title: "TypeScript frustrating migration" });
      return {
        threads: [
          {
            ...thread,
            queryIds: [input.query.queryId],
            queryIntents: [input.query.intent],
            queryTexts: [input.query.query],
            dedicated: input.target?.dedicated ?? false,
            dedicatedRelationshipConfidence: input.target?.confidence ?? 0,
            provenance: [
              {
                adapterId: "reddit_rss_search",
                method: input.target === undefined ? "global_rss" : "subreddit_rss",
                observedAt,
                sourceUrl: input.url,
              },
            ],
          },
        ],
        attempt: {
          adapterId: "reddit_rss_search",
          queryId: input.query.queryId,
          ...(input.target === undefined ? {} : { subreddit: input.target.subreddit }),
          attempted: true,
          requestCount: 1,
          durationMs: 2,
          rawItems: 1,
          acceptedItems: 1,
          outcome: "success",
        },
      };
    },
    fetchListing: async (input) => ({
      url: `https://www.reddit.com/svc/shreddit/community-more-posts/${input.sort}/?name=${input.target.subreddit}`,
      threads: [
        {
          ...candidate({ id: "abc123", title: "TypeScript frustrating migration" }),
          queryIds: [input.query.queryId],
          queryIntents: [input.query.intent],
          queryTexts: [input.query.query],
          dedicated: input.target.dedicated,
          dedicatedRelationshipConfidence: input.target.confidence,
          provenance: [
            {
              adapterId: "reddit_shreddit_listing",
              method: input.target.dedicated ? "dedicated_listing" : "subreddit_listing",
              observedAt,
              sourceUrl: `https://www.reddit.com/svc/shreddit/community-more-posts/${input.sort}/?name=${input.target.subreddit}`,
            },
          ],
          engagementObservations: [
            {
              observedAt,
              source: "reddit_live_listing",
              upvotes: 12,
              comments: 3,
              confidence: 0.95,
              stalePossible: false,
              limitations: [],
            },
          ],
        },
      ],
      attempt: {
        adapterId: "reddit_shreddit_listing",
        queryId: input.query.queryId,
        subreddit: input.target.subreddit,
        attempted: true,
        requestCount: 1,
        durationMs: 1,
        rawItems: 1,
        acceptedItems: 1,
        outcome: "success",
      },
    }),
    fetchArctic: async () => ({ observations: new Map(), attempts: [] }),
    fetchComments: async (input) => ({
      comments: [
        {
          sourceNativeId: "parent",
          author: "commenter1",
          body: "TypeScript setup is frustrating and too manual.",
          score: 5,
          createdAt: "2026-08-07T10:30:00.000Z",
          permalink: "https://www.reddit.com/r/typescript/comments/abc123/_/parent/",
          sequence: 0,
          limitations: [],
        },
        {
          sourceNativeId: "child",
          parentSourceNativeId: "parent",
          author: "commenter2",
          body: "We are switching from this tool and looking for an alternative to TypeScript workflow X.",
          score: 3,
          createdAt: "2026-08-07T10:40:00.000Z",
          permalink: "https://www.reddit.com/r/typescript/comments/abc123/_/child/",
          sequence: 1,
          limitations: [],
        },
      ].slice(0, input.maximumComments),
      totalComments: 3,
      observation: {
        observedAt,
        source: "reddit_live_comments",
        comments: 3,
        confidence: 0.95,
        stalePossible: false,
        limitations: [],
      },
      attempt: {
        adapterId: "reddit_shreddit_comments",
        ...(input.threadArtifactId === undefined
          ? {}
          : { threadArtifactId: input.threadArtifactId }),
        attempted: true,
        requestCount: 1,
        durationMs: 2,
        rawItems: 2,
        acceptedItems: 2,
        outcome: "success",
      },
    }),
  };
}

async function fixtureSearch(requestId: string) {
  const fixture = await runDiscovery(baseRequest({ requestId }), createTestContext());
  return { ...fixture.artifact, requestId };
}

describe("C1-J.2 controlled community runner", () => {
  it("produces valid thread/comment manifests, live engagement, deterministic signals and zero paid usage", async () => {
    const request = baseRequest({
      requestId: "req_runner_success",
      description: "Research TypeScript pain and switching in r/typescript.",
      subject: {
        type: "technology",
        name: "TypeScript",
        description: "TypeScript developer tooling",
      },
    });
    const result = await runSelectedCommunitySourceAdapters({
      request,
      searchResults: await fixtureSearch(request.requestId ?? "req_runner_success"),
      sourceConfiguration: configuration(),
      dependencies: successfulDependencies(),
    });
    expect(result.threads).toHaveLength(1);
    expect(result.threadManifest.summary.threadCount).toBe(1);
    expect(result.commentCollections[0]?.comments).toHaveLength(2);
    expect(result.commentCollections[0]?.comments[1]?.parentCommentId).toBe(
      result.commentCollections[0]?.comments[0]?.commentId,
    );
    expect(
      result.threadContext.threads[0]?.engagementObservations.some(
        (item) => item.source === "reddit_live_listing" && item.upvotes === 12,
      ),
    ).toBe(true);
    expect(
      result.threadContext.threads[0]?.engagementObservations.some(
        (item) => item.source === "reddit_live_comments" && item.comments === 3,
      ),
    ).toBe(true);
    expect(result.signals.signals.some((signal) => signal.type === "pain")).toBe(true);
    expect(result.signals.signals.some((signal) => signal.type === "switching_intent")).toBe(true);
    expect(result.telemetry.totals.paidRequests).toBe(0);
    expect(result.telemetry.totals.paidCredits).toBe(0);
    expect(() =>
      validateCommunityArtifactSet({
        plan: result.plan,
        threadManifest: result.threadManifest,
        threadContext: result.threadContext,
        threads: result.threads,
        commentManifest: result.commentManifest,
        commentContext: result.commentContext,
        commentCollections: result.commentCollections,
        signals: result.signals,
        telemetry: result.telemetry,
      }),
    ).not.toThrow();
  });

  it("keeps RSS-only results usable when listing/comments are challenged", async () => {
    const dependencies = successfulDependencies();
    dependencies.fetchListing = async (input) => ({
      url: `https://www.reddit.com/svc/shreddit/community-more-posts/${input.sort}/?name=${input.target.subreddit}`,
      threads: [],
      attempt: {
        adapterId: "reddit_shreddit_listing",
        queryId: input.query.queryId,
        subreddit: input.target.subreddit,
        attempted: true,
        requestCount: 1,
        durationMs: 1,
        rawItems: 0,
        acceptedItems: 0,
        outcome: "challenge_detected",
        safeFailureCode: "REDDIT_LISTING_CHALLENGE_DETECTED",
        safeFailureMessage: "challenge",
      },
    });
    dependencies.fetchComments = async (input) => ({
      comments: [],
      attempt: {
        adapterId: "reddit_shreddit_comments",
        ...(input.threadArtifactId === undefined
          ? {}
          : { threadArtifactId: input.threadArtifactId }),
        attempted: true,
        requestCount: 1,
        durationMs: 1,
        rawItems: 0,
        acceptedItems: 0,
        outcome: "challenge_detected",
        safeFailureCode: "REDDIT_COMMENT_CHALLENGE_DETECTED",
        safeFailureMessage: "challenge",
      },
    });
    const request = baseRequest({
      requestId: "req_runner_partial",
      description: "Research TypeScript pain in r/typescript.",
      subject: { type: "technology", name: "TypeScript", description: "TypeScript" },
    });
    const result = await runSelectedCommunitySourceAdapters({
      request,
      searchResults: await fixtureSearch("req_runner_partial"),
      sourceConfiguration: configuration(),
      dependencies,
    });
    expect(result.threads).toHaveLength(1);
    expect(result.commentCollections[0]?.comments).toHaveLength(0);
    expect(result.telemetry.totals.challengesDetected).toBeGreaterThan(0);
    expect(result.telemetry.warnings.join(" ")).toMatch(/challenged/iu);
  });

  it("distinguishes zero results from total route failure", async () => {
    const zero: CommunitySourceRunnerDependencies = {
      ...successfulDependencies(),
      fetchRss: async (input) => ({
        threads: [],
        attempt: {
          adapterId: "reddit_rss_search",
          queryId: input.query.queryId,
          attempted: true,
          requestCount: 1,
          durationMs: 1,
          rawItems: 0,
          acceptedItems: 0,
          outcome: "zero_results",
        },
      }),
      fetchListing: async (input) => ({
        url: "https://www.reddit.com/",
        threads: [],
        attempt: {
          adapterId: "reddit_shreddit_listing",
          queryId: input.query.queryId,
          subreddit: input.target.subreddit,
          attempted: true,
          requestCount: 1,
          durationMs: 1,
          rawItems: 0,
          acceptedItems: 0,
          outcome: "zero_results",
        },
      }),
      fetchComments: async () => ({
        comments: [],
        attempt: {
          adapterId: "reddit_shreddit_comments",
          attempted: false,
          requestCount: 0,
          durationMs: 0,
          rawItems: 0,
          acceptedItems: 0,
          outcome: "zero_results",
        },
      }),
    };
    const request = baseRequest({
      requestId: "req_zero",
      subject: { type: "technology", name: "TypeScript", description: "TypeScript" },
    });
    const zeroResult = await runSelectedCommunitySourceAdapters({
      request,
      searchResults: await fixtureSearch("req_zero"),
      sourceConfiguration: configuration(),
      dependencies: zero,
    });
    expect(zeroResult.threads).toHaveLength(0);
    expect(
      zeroResult.telemetry.attempts.some((attempt) => attempt.outcome === "zero_results"),
    ).toBe(true);

    const failed: CommunitySourceRunnerDependencies = {
      ...zero,
      fetchRss: async (input) => ({
        threads: [],
        attempt: {
          adapterId: "reddit_rss_search",
          queryId: input.query.queryId,
          attempted: true,
          requestCount: 1,
          durationMs: 1,
          rawItems: 0,
          acceptedItems: 0,
          outcome: "failed",
          safeFailureCode: "REDDIT_RSS_TIMEOUT",
          safeFailureMessage: "timeout",
        },
      }),
      fetchListing: async (input) => ({
        url: "https://www.reddit.com/",
        threads: [],
        attempt: {
          adapterId: "reddit_shreddit_listing",
          queryId: input.query.queryId,
          subreddit: input.target.subreddit,
          attempted: true,
          requestCount: 1,
          durationMs: 1,
          rawItems: 0,
          acceptedItems: 0,
          outcome: "challenge_detected",
          safeFailureCode: "REDDIT_LISTING_CHALLENGE_DETECTED",
          safeFailureMessage: "challenge",
        },
      }),
    };
    await expect(
      runSelectedCommunitySourceAdapters({
        request: { ...request, requestId: "req_failed" },
        searchResults: await fixtureSearch("req_failed"),
        sourceConfiguration: configuration(),
        dependencies: failed,
      }),
    ).rejects.toThrow(/REDDIT_ALL_KEYLESS_ROUTES_FAILED/u);
  });

  it("excludes source-native safety-marked threads from drill, semantic evidence and signals", async () => {
    const dependencies = successfulDependencies();
    dependencies.fetchRss = async (input) => ({
      threads: [],
      attempt: {
        adapterId: "reddit_rss_search",
        queryId: input.query.queryId,
        attempted: true,
        requestCount: 1,
        durationMs: 1,
        rawItems: 0,
        acceptedItems: 0,
        outcome: "zero_results",
      },
    });
    dependencies.fetchListing = async (input) => ({
      url: "https://www.reddit.com/svc/shreddit/community-more-posts/top/?name=typescript",
      threads: [
        candidate({
          id: "unsafe1",
          title: "TypeScript frustrating safety fixture",
          contentSafetyExcluded: true,
          contentSafetyIndicator: "over_18=true",
          dedicated: true,
          queryIds: [input.query.queryId],
          queryIntents: [input.query.intent],
          queryTexts: [input.query.query],
        }),
      ],
      attempt: {
        adapterId: "reddit_shreddit_listing",
        queryId: input.query.queryId,
        subreddit: input.target.subreddit,
        attempted: true,
        requestCount: 1,
        durationMs: 1,
        rawItems: 1,
        acceptedItems: 1,
        outcome: "success",
      },
    });
    let commentCalls = 0;
    dependencies.fetchComments = async () => {
      commentCalls += 1;
      throw new Error("must not drill safety-excluded content");
    };
    const request = baseRequest({
      requestId: "req_safe",
      description: "Research TypeScript in r/typescript.",
      subject: { type: "technology", name: "TypeScript", description: "TypeScript" },
    });
    const result = await runSelectedCommunitySourceAdapters({
      request,
      searchResults: await fixtureSearch("req_safe"),
      sourceConfiguration: configuration(),
      dependencies,
    });
    expect(commentCalls).toBe(0);
    expect(result.threads).toHaveLength(0);
    expect(result.signals.signals).toHaveLength(0);
    expect(
      result.telemetry.attempts.some((attempt) => attempt.outcome === "content_safety_excluded"),
    ).toBe(true);
  });
});

describe("C1-J.2 CLI and atomic artifact output", () => {
  it("parses community and combined source families with bounded Reddit overrides", () => {
    expect(
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "hiring,community",
        "--reddit-depth",
        "deep",
        "--reddit-max-queries",
        "4",
        "--reddit-max-subreddits",
        "5",
        "--reddit-max-threads",
        "50",
        "--reddit-max-thread-drill",
        "8",
      ]),
    ).toMatchObject({
      sourceFamilies: ["hiring", "community"],
      redditDepth: "deep",
      maximumRedditQueries: 4,
      maximumRedditSubreddits: 5,
      maximumRedditThreads: 50,
      maximumRedditThreadDrill: 8,
    });
    expect(() =>
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "github",
      ]),
    ).toThrow(/supports hiring, community, developer, video, and specialized/u);
  });

  it("writes the complete community artifact set atomically using run-relative manifest paths", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ude-reddit-cli-"));
    tempPaths.push(directory);
    const inputPath = join(directory, "request.json");
    const outputPath = join(directory, "search-results.v2.json");
    const request = baseRequest({
      requestId: "req_cli_reddit",
      description: "Research TypeScript pain in r/typescript.",
      subject: { type: "technology", name: "TypeScript", description: "TypeScript" },
    });
    await writeFile(inputPath, `${JSON.stringify(request)}\n`, "utf8");
    const run = await runDiscoveryFromFile(inputPath, outputPath, {
      providerMode: "fixture_only",
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["community"],
      redditDepth: "default",
      maximumRedditQueries: 1,
      maximumRedditSubreddits: 2,
      maximumRedditThreads: 5,
      maximumRedditThreadDrill: 2,
      communitySourceAdapterDependencies: successfulDependencies(),
      environment: {},
    });
    expect(run.sourceFamilies).toEqual(["community"]);
    for (const path of [
      communitySourcePlanOutputPath(outputPath),
      threadManifestOutputPath(outputPath),
      communityThreadContextOutputPath(outputPath),
      commentCollectionManifestOutputPath(outputPath),
      communityCommentContextOutputPath(outputPath),
      communitySignalsOutputPath(outputPath),
      communitySourceTelemetryOutputPath(outputPath),
    ]) {
      expect(JSON.parse(await readFile(path, "utf8"))).toBeTruthy();
      await expect(readFile(`${path}.tmp`, "utf8")).rejects.toThrow();
    }
    const manifest = JSON.parse(await readFile(threadManifestOutputPath(outputPath), "utf8")) as {
      threadArtifacts: Array<{ relativeArtifactPath: string }>;
    };
    expect(manifest.threadArtifacts[0]?.relativeArtifactPath).toMatch(/^community\/threads\//u);
    expect(
      await readFile(
        join(
          communityOutputDirectory(outputPath),
          manifest.threadArtifacts[0]!.relativeArtifactPath.replace(/^community\//u, ""),
        ),
        "utf8",
      ),
    ).toContain('"artifactKind": "thread.v1"');
  });
});
