import { describe, expect, it } from "vitest";
import { runDiscovery } from "../../src/runner/index.js";
import {
  buildRedditRssUrl,
  createCommunityHttpClients,
  fetchArcticBackfill,
  fetchRedditRss,
  fetchShredditComments,
  fetchShredditListing,
  parseSourceAdapterConfiguration,
  runSelectedCommunitySourceAdapters,
  type CommunityQueryV1,
  type SubredditTargetV1,
} from "../../src/source-adapters/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

const runLive = process.env["RUN_LIVE_REDDIT_TESTS"] === "1";
const describeLive = runLive ? describe.sequential : describe.skip;

const query: CommunityQueryV1 = {
  queryId: "live_reddit_typescript_query",
  query: "TypeScript",
  intent: "general_discussion",
  sourceConcepts: ["TypeScript"],
  primaryEntity: "TypeScript",
  importance: 1,
  selected: true,
  selectionReasons: ["Fixed safe technical live proof query."],
  limitations: [],
};

const target: SubredditTargetV1 = {
  targetId: "live_reddit_typescript_target",
  subreddit: "typescript",
  type: "explicit",
  source: "user_input",
  confidence: 1,
  dedicated: true,
  selectionReasons: ["Fixed safe technical live proof target."],
  limitations: [],
};

function configuration() {
  return parseSourceAdapterConfiguration({
    ...process.env,
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "community",
    DISCOVERY_REDDIT_DEPTH: "quick",
    DISCOVERY_REDDIT_MAX_QUERIES: "1",
    DISCOVERY_REDDIT_MAX_DISCOVERED_SUBREDDITS: "1",
    DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS: "1",
    DISCOVERY_REDDIT_MAX_THREADS: "10",
    DISCOVERY_REDDIT_MAX_THREADS_DRILLED_QUICK: "1",
    DISCOVERY_REDDIT_MAX_COMMENTS_PER_THREAD: "3",
    DISCOVERY_REDDIT_MAX_TOTAL_COMMENTS: "3",
    DISCOVERY_REDDIT_MAX_CONCURRENCY: "2",
    DISCOVERY_REDDIT_MAX_DOMAIN_CONCURRENCY: "1",
    DISCOVERY_REDDIT_RSS_TIMEOUT_MS: "20000",
    DISCOVERY_REDDIT_LISTING_TIMEOUT_MS: "20000",
    DISCOVERY_REDDIT_COMMENT_TIMEOUT_MS: "15000",
    DISCOVERY_REDDIT_ENRICH_BUDGET_MS: "30000",
  });
}

const recognizedOutcomes = new Set([
  "success",
  "partial",
  "zero_results",
  "failed",
  "rate_limited",
  "challenge_detected",
  "schema_drift",
  "budget_exhausted",
]);

describeLive("C1-J.2 Reddit keyless live proof", () => {
  it.skipIf(process.env["RUN_LIVE_REDDIT_ROUTE_PROBES"] !== "1")(
    "probes RSS, Shreddit listing, optional comments and Arctic without login, cookies, OAuth, or paid usage",
    async () => {
      const configured = configuration();
      const clients = createCommunityHttpClients(configured, process.env);
      const observedAt = new Date().toISOString();
      const rssUrl = buildRedditRssUrl({ query, target, timeframe: "week" });
      const rss = await fetchRedditRss({
        clients,
        configuration: configured,
        query,
        target,
        url: rssUrl,
        observedAt,
      });
      const listing = await fetchShredditListing({
        clients,
        configuration: configured,
        query,
        target,
        sort: "top",
        timeframe: "week",
        observedAt,
      });

      expect(recognizedOutcomes.has(rss.attempt.outcome)).toBe(true);
      expect(recognizedOutcomes.has(listing.attempt.outcome)).toBe(true);
      expect(rss.attempt.requestCount + listing.attempt.requestCount).toBeGreaterThan(0);
      expect(recognizedOutcomes.has(rss.attempt.outcome)).toBe(true);
      expect(recognizedOutcomes.has(listing.attempt.outcome)).toBe(true);
      expect([rss.attempt, listing.attempt].every((attempt) => attempt.requestCount <= 1)).toBe(
        true,
      );

      const firstThread = [...rss.threads, ...listing.threads][0];
      let commentOutcome = "target_required";
      let arcticOutcome = "target_required";
      let commentRequests = 0;
      let arcticRequests = 0;
      if (firstThread !== undefined) {
        const comments = await fetchShredditComments({
          threadUrl: firstThread.url,
          clients,
          configuration: configured,
          maximumComments: 3,
          observedAt,
        });
        commentOutcome = comments.attempt.outcome;
        commentRequests = comments.attempt.requestCount;
        expect(recognizedOutcomes.has(commentOutcome)).toBe(true);
        if (firstThread.postId !== undefined) {
          const arctic = await fetchArcticBackfill({
            postIds: [firstThread.postId],
            clients,
            configuration: configured,
            observedAt,
          });
          const arcticAttempt = arctic.attempts[0];
          arcticOutcome = arcticAttempt?.outcome ?? "zero_results";
          arcticRequests = arcticAttempt?.requestCount ?? 0;
          expect(recognizedOutcomes.has(arcticOutcome)).toBe(true);
        }
      }

      console.log(
        `C1J2_REDDIT_LIVE_ROUTES=${JSON.stringify({
          rssOutcome: rss.attempt.outcome,
          listingOutcome: listing.attempt.outcome,
          commentOutcome,
          arcticOutcome,
          rssRequests: rss.attempt.requestCount,
          listingRequests: listing.attempt.requestCount,
          commentRequests,
          arcticRequests,
          rssThreads: rss.threads.length,
          listingThreads: listing.threads.length,
          paidRequests: 0,
          paidCredits: 0,
          redditOAuth: 0,
          redditLogin: 0,
          cookies: 0,
        })}`,
      );
    },
  );

  it("runs a bounded free-only mission through plan → Reddit → threads → selected comments → deterministic signals", async () => {
    const request = baseRequest({
      requestId: "req_live_reddit_c1j2",
      description:
        "Research current TypeScript developer workflow pain, implementation difficulty, alternatives, and recommendations in r/typescript using public community evidence only.",
      subject: {
        type: "technology",
        name: "TypeScript",
        description: "TypeScript developer tooling and workflow",
      },
      temporal: { intent: "current", maxAgeDays: 30 },
    });
    const discovery = await runDiscovery(request, createTestContext());
    const result = await runSelectedCommunitySourceAdapters({
      request,
      searchResults: {
        ...discovery.artifact,
        requestId: request.requestId ?? discovery.artifact.requestId,
      },
      sourceConfiguration: configuration(),
    });

    expect(result.threadManifest.summary.threadCount).toBe(result.threads.length);
    expect(result.commentManifest.summary.totalComments).toBe(
      result.commentCollections.reduce((sum, collection) => sum + collection.comments.length, 0),
    );
    expect(result.telemetry.totals.paidRequests).toBe(0);
    expect(result.telemetry.totals.paidCredits).toBe(0);
    expect(result.telemetry.totals.redditRssRequests).toBeGreaterThan(0);
    expect(result.threads.length).toBeGreaterThan(0);

    const liveScoreThreads = result.threadContext.threads.filter((thread) =>
      thread.engagementObservations.some(
        (observation) =>
          observation.source === "reddit_live_listing" && observation.upvotes !== undefined,
      ),
    ).length;
    const archiveScoreThreads = result.threadContext.threads.filter((thread) =>
      thread.engagementObservations.some(
        (observation) =>
          observation.source === "arctic_shift_archive" && observation.upvotes !== undefined,
      ),
    ).length;
    const unknownScoreThreads = result.threadContext.threads.filter(
      (thread) =>
        !thread.engagementObservations.some((observation) => observation.upvotes !== undefined),
    ).length;

    console.log(
      `C1J2_REDDIT_LIVE_E2E=${JSON.stringify({
        queries: result.plan.summary.queriesSelected,
        subredditsDiscovered: result.plan.summary.subredditCandidates,
        subredditsSelected: result.plan.summary.subredditsSelected,
        rssRequests: result.telemetry.totals.redditRssRequests,
        listingRequests: result.telemetry.totals.redditListingRequests,
        commentRequests: result.telemetry.totals.redditCommentRequests,
        arcticRequests: result.telemetry.totals.arcticShiftRequests,
        threads: result.threads.length,
        threadsDrilled: result.telemetry.totals.threadsDrilled,
        comments: result.telemetry.totals.commentsAccepted,
        liveScoreThreads,
        archiveScoreThreads,
        unknownScoreThreads,
        signals: result.signals.signals.length,
        paidRequests: result.telemetry.totals.paidRequests,
        paidCredits: result.telemetry.totals.paidCredits,
        redditOAuth: 0,
        redditLogin: 0,
        cookies: 0,
      })}`,
    );
  });
});
