import { deterministicArtifactId } from "../../../extraction/contracts/artifact-identity.js";
import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SearchResultsArtifactV2 } from "../../../contracts/search-results-artifact.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  CommentCollectionManifestArtifactV1Schema,
  CommunityCommentContextArtifactV1Schema,
  CommunitySourceRunTelemetryArtifactV1Schema,
  CommunityThreadContextArtifactV1Schema,
  ThreadManifestArtifactV1Schema,
  type CommunityAdapterAttemptTelemetryV1,
  type CommunityCommentContextArtifactV1,
  type CommunitySourcePlanArtifactV1,
  type CommunityThreadContextArtifactV1,
} from "../../contracts/community.js";
import {
  CommentCollectionArtifactV1Schema,
  ThreadArtifactV1Schema,
  type CommentCollectionArtifactV1,
  type ThreadArtifactV1,
} from "../../contracts/universal.js";
import {
  commentCollectionArtifactDigest,
  deterministicCommentCollectionManifestId,
  deterministicCommunityCommentContextId,
  deterministicCommunityTelemetryId,
  deterministicCommunityThreadContextId,
  deterministicRedditCommentId,
  deterministicRedditThreadId,
  deterministicThreadManifestId,
  threadArtifactDigest,
} from "../../contracts/community-identity.js";
import { validateCommunityArtifactSet } from "../../contracts/community-validators.js";
import { buildCommunitySourcePlan } from "../planning/community-plan.js";
import { planCommunityQueries } from "../planning/community-query-planner.js";
import { analyzeCommunitySignals } from "../signals/community-signal-analyzer.js";
import { fetchArcticBackfill } from "../reddit/arctic.js";
import { fetchShredditComments } from "../reddit/comments.js";
import { createCommunityHttpClients, type CommunityHttpClients } from "../reddit/reddit-http.js";
import { fetchShredditListing } from "../reddit/listing.js";
import {
  applyArchiveObservations,
  filterTemporalAndRelevant,
  mergeThreadCandidates,
  selectThreadsForDrill,
} from "../reddit/merge.js";
import {
  buildRedditListingRssUrl,
  buildRedditRssUrl,
  fetchRedditRss,
  redditTimeframe,
} from "../reddit/rss.js";
import { subredditSafetyExcluded } from "../reddit/reddit-url.js";
import type {
  RedditCommentCandidate,
  RedditLaneAttempt,
  RedditThreadCandidate,
} from "../reddit/types.js";

export const COMMUNITY_RUNNER_VERSION = "reddit_keyless_runner@1.0.0";

export interface CommunitySourceRunnerDependencies {
  clients?: CommunityHttpClients;
  now?: () => Date;
  fetchRss?: typeof fetchRedditRss;
  fetchListing?: typeof fetchShredditListing;
  fetchComments?: typeof fetchShredditComments;
  fetchArctic?: typeof fetchArcticBackfill;
}

export interface CommunitySourceRunnerResult {
  plan: CommunitySourcePlanArtifactV1;
  threadManifest: ReturnType<typeof ThreadManifestArtifactV1Schema.parse>;
  threadContext: CommunityThreadContextArtifactV1;
  threads: ThreadArtifactV1[];
  commentManifest: ReturnType<typeof CommentCollectionManifestArtifactV1Schema.parse>;
  commentContext: CommunityCommentContextArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
  signals: ReturnType<typeof analyzeCommunitySignals>;
  telemetry: ReturnType<typeof CommunitySourceRunTelemetryArtifactV1Schema.parse>;
}

function attemptsToTelemetry(attempts: RedditLaneAttempt[]): CommunityAdapterAttemptTelemetryV1[] {
  return attempts.map((attempt) => ({ ...attempt }));
}

function listingSorts(
  depth: SourceAdapterConfiguration["reddit"]["depth"],
): Array<"top" | "hot" | "new"> {
  return depth === "quick" ? ["top"] : depth === "default" ? ["top", "hot"] : ["top", "hot", "new"];
}

function bestMetric(
  thread: RedditThreadCandidate,
  metric: "upvotes" | "comments",
): number | undefined {
  const priority = {
    reddit_live_listing: 3,
    reddit_live_comments: 2,
    arctic_shift_archive: 1,
  } as const;
  return [...thread.engagementObservations]
    .filter((observation) => observation[metric] !== undefined)
    .sort(
      (left, right) =>
        priority[right.source] - priority[left.source] || right.confidence - left.confidence,
    )[0]?.[metric];
}

function bestEngagement(thread: RedditThreadCandidate): ThreadArtifactV1["engagement"] | undefined {
  const upvotes = bestMetric(thread, "upvotes");
  const comments = bestMetric(thread, "comments");
  if (upvotes === undefined && comments === undefined) return undefined;
  const confidence = Math.max(
    0,
    ...thread.engagementObservations.map((observation) => observation.confidence),
  );
  return {
    observedAt:
      [...thread.engagementObservations].sort(
        (left, right) => Date.parse(right.observedAt) - Date.parse(left.observedAt),
      )[0]?.observedAt ?? new Date(0).toISOString(),
    ...(upvotes === undefined ? {} : { upvotes }),
    ...(comments === undefined ? {} : { comments }),
    confidence,
    limitations: [
      ...new Set(thread.engagementObservations.flatMap((observation) => observation.limitations)),
    ],
  };
}

function buildThreadArtifacts(input: {
  requestId: string;
  candidates: RedditThreadCandidate[];
}): Array<{ artifact: ThreadArtifactV1; candidate: RedditThreadCandidate }> {
  return input.candidates.map((candidate) => {
    const artifactId = deterministicRedditThreadId({
      requestId: input.requestId,
      ...(candidate.postId === undefined ? {} : { postId: candidate.postId }),
      canonicalUrl: candidate.url,
    });
    const engagement = bestEngagement(candidate);
    const artifact = ThreadArtifactV1Schema.parse({
      schemaVersion: "1.0",
      artifactKind: "thread.v1",
      artifactId,
      requestId: input.requestId,
      sourceAdapterId: "reddit_keyless",
      ...(candidate.postId === undefined ? {} : { sourceNativeId: candidate.postId }),
      ...(candidate.title === undefined ? {} : { title: candidate.title }),
      ...(candidate.body === undefined ? {} : { body: candidate.body }),
      ...(candidate.author === undefined ? {} : { author: { handle: candidate.author } }),
      url: candidate.url,
      ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
      ...(candidate.updatedAt === undefined ? {} : { updatedAt: candidate.updatedAt }),
      ...(engagement === undefined ? {} : { engagement }),
      trustClassification: "untrusted_public_content",
      limitations: candidate.limitations,
    });
    return { artifact, candidate };
  });
}

function buildCommentCollection(input: {
  requestId: string;
  threadArtifactId: string;
  candidates: RedditCommentCandidate[];
}): {
  artifact: CommentCollectionArtifactV1;
  contexts: CommunityCommentContextArtifactV1["comments"];
} {
  const idByNative = new Map<string, string>();
  for (const candidate of input.candidates) {
    const commentId = deterministicRedditCommentId({
      threadArtifactId: input.threadArtifactId,
      ...(candidate.sourceNativeId === undefined
        ? {}
        : { sourceNativeId: candidate.sourceNativeId }),
      ...(candidate.parentSourceNativeId === undefined
        ? {}
        : { parentCommentId: candidate.parentSourceNativeId }),
      ...(candidate.author === undefined ? {} : { author: candidate.author }),
      body: candidate.body ?? "",
      ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
    });
    if (candidate.sourceNativeId !== undefined) idByNative.set(candidate.sourceNativeId, commentId);
  }
  const comments = input.candidates.flatMap((candidate, sequence) => {
    const body = candidate.body?.trim();
    if (!body) return [];
    const nativeCommentId =
      candidate.sourceNativeId === undefined ? undefined : idByNative.get(candidate.sourceNativeId);
    const commentId =
      nativeCommentId ??
      deterministicRedditCommentId({
        threadArtifactId: input.threadArtifactId,
        ...(candidate.parentSourceNativeId === undefined
          ? {}
          : { parentCommentId: candidate.parentSourceNativeId }),
        ...(candidate.author === undefined ? {} : { author: candidate.author }),
        body,
        ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
      });
    const parentCommentId =
      candidate.parentSourceNativeId === undefined
        ? undefined
        : idByNative.get(candidate.parentSourceNativeId);
    return [
      {
        commentId,
        ...(candidate.sourceNativeId === undefined
          ? {}
          : { sourceNativeId: candidate.sourceNativeId }),
        ...(parentCommentId === undefined ? {} : { parentCommentId }),
        ...(candidate.author === undefined ? {} : { author: { handle: candidate.author } }),
        body,
        ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
        ...(candidate.score === undefined
          ? {}
          : {
              engagement: {
                observedAt: candidate.createdAt ?? new Date(0).toISOString(),
                upvotes: candidate.score,
                confidence: 0.95,
                limitations: [],
              },
            }),
        sequence,
        trustClassification: "untrusted_public_content" as const,
        limitations: candidate.limitations,
      },
    ];
  });
  const withoutId: Omit<CommentCollectionArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "comment_collection.v1",
    requestId: input.requestId,
    threadArtifactId: input.threadArtifactId,
    comments,
    summary: {
      commentsCollected: comments.length,
      maximumDepthObserved: comments.some((comment) => comment.parentCommentId !== undefined)
        ? 1
        : 0,
      truncated: input.candidates.some((candidate) =>
        candidate.limitations.some((limitation) => /truncated/iu.test(limitation)),
      ),
    },
    limitations: [
      "Only bounded top public comments were retained; this is not a full Reddit thread tree.",
    ],
  };
  const artifact = CommentCollectionArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicArtifactId(input.requestId, "comment_collection.v1", withoutId),
  });
  const contexts = comments.map((comment) => {
    const source =
      input.candidates.find(
        (candidate) =>
          candidate.sourceNativeId !== undefined &&
          candidate.sourceNativeId === comment.sourceNativeId,
      ) ?? input.candidates[comment.sequence];
    return {
      threadArtifactId: input.threadArtifactId,
      commentId: comment.commentId,
      ...(source?.permalink === undefined ? {} : { permalink: source.permalink }),
      limitations: source?.limitations ?? [],
    };
  });
  return { artifact, contexts };
}

function controlledAbort(
  parent: AbortSignal | undefined,
  budgetMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), budgetMs);
  const onAbort = () => controller.abort();
  parent?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeout);
      parent?.removeEventListener("abort", onAbort);
    },
  };
}

export async function runSelectedCommunitySourceAdapters(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  sourceConfiguration: SourceAdapterConfiguration;
  dependencies?: CommunitySourceRunnerDependencies;
  signal?: AbortSignal;
}): Promise<CommunitySourceRunnerResult> {
  if (
    input.sourceConfiguration.mode !== "selected_sources" ||
    !input.sourceConfiguration.sourceFamilies.includes("community")
  ) {
    throw new Error(
      "SOURCE_ADAPTER_MODE_INVALID: community source adapters require selected_sources and the community family.",
    );
  }
  if (!input.sourceConfiguration.reddit.enabled)
    throw new Error("REDDIT_PLAN_INVALID: Reddit community source is disabled.");
  const dependencies = input.dependencies ?? {};
  const now = dependencies.now ?? (() => new Date());
  const clients = dependencies.clients ?? createCommunityHttpClients(input.sourceConfiguration);
  const fetchRss = dependencies.fetchRss ?? fetchRedditRss;
  const fetchListing = dependencies.fetchListing ?? fetchShredditListing;
  const fetchComments = dependencies.fetchComments ?? fetchShredditComments;
  const fetchArctic = dependencies.fetchArctic ?? fetchArcticBackfill;
  const startedAt = now();
  const observedAt = startedAt.toISOString();
  const attempts: RedditLaneAttempt[] = [];
  const queries = planCommunityQueries({
    request: input.request,
    configuration: input.sourceConfiguration,
    now: startedAt,
  });
  const selectedQueries = queries.filter((query) => query.selected);
  const provisionalPlan = buildCommunitySourcePlan({
    request: input.request,
    searchResults: input.searchResults,
    configuration: input.sourceConfiguration,
    queries,
    now: startedAt,
  });
  const timeframe = redditTimeframe(provisionalPlan.temporalWindow);

  const globalRssResults = await Promise.all(
    selectedQueries.map(async (query) => {
      const url = buildRedditRssUrl({ query, timeframe });
      return await fetchRss({
        clients,
        configuration: input.sourceConfiguration,
        query,
        url,
        observedAt,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }),
  );
  attempts.push(...globalRssResults.map((result) => result.attempt));
  const globalRssThreads = globalRssResults.flatMap((result) => result.threads);

  const plan = buildCommunitySourcePlan({
    request: input.request,
    searchResults: input.searchResults,
    configuration: input.sourceConfiguration,
    queries,
    rssThreads: globalRssThreads,
    now: startedAt,
  });
  const targets = plan.subredditTargets.filter(
    (target) => !subredditSafetyExcluded(target.subreddit),
  );
  const dedicatedTargets = targets.filter((target) => target.dedicated);
  const selectedBroadTargets = targets.filter(
    (target) => !target.dedicated && target.source !== "rss_results",
  );
  const derivedBroadTargets = targets.filter(
    (target) => !target.dedicated && target.source === "rss_results",
  );

  const targetedRssJobs: Array<
    Promise<{ threads: RedditThreadCandidate[]; attempt: RedditLaneAttempt }>
  > = [];
  for (const query of selectedQueries) {
    for (const target of targets) {
      targetedRssJobs.push(
        fetchRss({
          clients,
          configuration: input.sourceConfiguration,
          query,
          target,
          url: buildRedditRssUrl({ query, target, timeframe }),
          observedAt,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        }),
      );
      if (target.source !== "rss_results" || target.dedicated) {
        const sorts =
          input.sourceConfiguration.reddit.depth === "quick"
            ? ([] as Array<"top" | "hot" | "new">)
            : listingSorts(input.sourceConfiguration.reddit.depth);
        for (const sort of sorts)
          targetedRssJobs.push(
            fetchRss({
              clients,
              configuration: input.sourceConfiguration,
              query,
              target,
              url: buildRedditListingRssUrl({ subreddit: target.subreddit, sort, timeframe }),
              observedAt,
              ...(input.signal === undefined ? {} : { signal: input.signal }),
            }),
          );
      }
    }
  }
  const targetedRssResults = await Promise.all(targetedRssJobs);
  attempts.push(...targetedRssResults.map((result) => result.attempt));

  const dedicatedListingJobs = dedicatedTargets.flatMap((target) =>
    selectedQueries.slice(0, 1).flatMap((query) =>
      (["top", "hot", "new"] as const).map((sort) =>
        fetchListing({
          clients,
          configuration: input.sourceConfiguration,
          query,
          target,
          sort,
          timeframe,
          observedAt,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        }),
      ),
    ),
  );
  const broadListingJobs = selectedBroadTargets.flatMap((target) =>
    selectedQueries.slice(0, 1).flatMap((query) =>
      listingSorts(input.sourceConfiguration.reddit.depth).map((sort) =>
        fetchListing({
          clients,
          configuration: input.sourceConfiguration,
          query,
          target,
          sort,
          timeframe,
          observedAt,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        }),
      ),
    ),
  );
  const scoreOnlyJobs = derivedBroadTargets.flatMap((target) =>
    selectedQueries.slice(0, 1).flatMap((query) =>
      listingSorts(input.sourceConfiguration.reddit.depth).map((sort) =>
        fetchListing({
          clients,
          configuration: input.sourceConfiguration,
          query,
          target,
          sort,
          timeframe,
          observedAt,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        }),
      ),
    ),
  );
  const [dedicatedListingResults, broadListingResults, scoreOnlyResults] = await Promise.all([
    Promise.all(dedicatedListingJobs),
    Promise.all(broadListingJobs),
    Promise.all(scoreOnlyJobs),
  ]);
  attempts.push(
    ...[...dedicatedListingResults, ...broadListingResults, ...scoreOnlyResults].map(
      (result) => result.attempt,
    ),
  );

  const merge = mergeThreadCandidates({
    dedicatedListings: dedicatedListingResults.flatMap((result) => result.threads),
    broadListingDiscovery: broadListingResults.flatMap((result) => result.threads),
    rssThreads: [...globalRssThreads, ...targetedRssResults.flatMap((result) => result.threads)],
    scoreOnlyListings: scoreOnlyResults.flatMap((result) => result.threads),
  });

  const missingLiveScoreIds = merge.threads
    .filter(
      (thread) =>
        thread.postId !== undefined &&
        !thread.engagementObservations.some(
          (observation) =>
            observation.source === "reddit_live_listing" && observation.upvotes !== undefined,
        ),
    )
    .flatMap((thread) => (thread.postId === undefined ? [] : [thread.postId]));
  const arctic = await fetchArctic({
    postIds: missingLiveScoreIds,
    clients,
    configuration: input.sourceConfiguration,
    observedAt,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  attempts.push(...arctic.attempts);
  applyArchiveObservations(merge.threads, arctic.observations, observedAt);

  const filtered = filterTemporalAndRelevant({
    threads: merge.threads,
    plan,
    relevanceFloor: input.sourceConfiguration.reddit.relevanceFloor,
    now: startedAt,
  }).slice(0, input.sourceConfiguration.reddit.maximumThreads);
  const drillCandidates = selectThreadsForDrill({
    threads: filtered,
    maximum: plan.policy.maximumThreadsDrilled,
    now: startedAt,
  });
  const provisionalThreadArtifacts = buildThreadArtifacts({
    requestId: plan.requestId,
    candidates: filtered,
  });
  const threadIdByUrl = new Map(
    provisionalThreadArtifacts.map(({ artifact }) => [artifact.url, artifact.artifactId]),
  );

  const budget = controlledAbort(input.signal, input.sourceConfiguration.reddit.enrichBudgetMs);
  const commentResults: Array<{
    thread: RedditThreadCandidate;
    comments: RedditCommentCandidate[];
    totalComments?: number;
    observation?: Parameters<typeof applyArchiveObservations>[1] extends never
      ? never
      : CommunityThreadContextArtifactV1["threads"][number]["engagementObservations"][number];
    attempt: RedditLaneAttempt;
  }> = [];
  let commentsRemaining = input.sourceConfiguration.reddit.maximumTotalComments;
  try {
    for (
      let index = 0;
      index < drillCandidates.length && commentsRemaining > 0 && !budget.signal.aborted;
      index += input.sourceConfiguration.reddit.maximumConcurrency
    ) {
      const batch = drillCandidates.slice(
        index,
        index + input.sourceConfiguration.reddit.maximumConcurrency,
      );
      const results = await Promise.all(
        batch.map(async (thread) => {
          const maximumComments = Math.min(
            input.sourceConfiguration.reddit.maximumCommentsPerThread,
            commentsRemaining,
          );
          const threadArtifactId = threadIdByUrl.get(thread.url);
          const result = await fetchComments({
            threadUrl: thread.url,
            ...(threadArtifactId === undefined ? {} : { threadArtifactId }),
            clients,
            configuration: input.sourceConfiguration,
            maximumComments,
            observedAt,
            signal: budget.signal,
          });
          return { thread, ...result };
        }),
      );
      for (const result of results) {
        const accepted = result.comments.slice(0, commentsRemaining);
        commentsRemaining -= accepted.length;
        commentResults.push({ ...result, comments: accepted });
        attempts.push(result.attempt);
        if (result.observation !== undefined)
          result.thread.engagementObservations.push(result.observation);
      }
    }
  } finally {
    budget.cleanup();
  }

  const threadArtifactsWithCandidates = buildThreadArtifacts({
    requestId: plan.requestId,
    candidates: filtered,
  });
  const threads = threadArtifactsWithCandidates
    .filter(({ candidate }) => !candidate.contentSafetyExcluded)
    .map(({ artifact }) => artifact);
  const excludedThreadIds = new Set(
    threadArtifactsWithCandidates
      .filter(({ candidate }) => candidate.contentSafetyExcluded)
      .map(({ artifact }) => artifact.artifactId),
  );
  for (const excludedId of excludedThreadIds)
    attempts.push({
      adapterId: "reddit_keyless",
      threadArtifactId: excludedId,
      attempted: false,
      requestCount: 0,
      durationMs: 0,
      rawItems: 1,
      acceptedItems: 0,
      outcome: "content_safety_excluded",
      safeFailureCode: "COMMUNITY_CONTENT_SAFETY_EXCLUDED",
      safeFailureMessage:
        "Source-native or bounded community safety policy excluded the thread from drill/evidence.",
    });
  const candidateByThreadId = new Map(
    threadArtifactsWithCandidates.map(({ artifact, candidate }) => [
      artifact.artifactId,
      candidate,
    ]),
  );

  const threadManifestWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "thread_manifest.v1" as const,
    requestId: plan.requestId,
    sourceFamily: "community" as const,
    sourceAdapterId: "reddit_keyless" as const,
    threadArtifacts: threads.map((thread) => ({
      threadArtifactId: thread.artifactId,
      contentDigest: threadArtifactDigest(thread),
      relativeArtifactPath: `community/threads/${thread.artifactId}.thread.v1.json`,
    })),
    summary: { threadCount: threads.length },
    warnings: [],
  };
  const threadManifest = ThreadManifestArtifactV1Schema.parse({
    ...threadManifestWithoutId,
    artifactId: deterministicThreadManifestId(threadManifestWithoutId),
  });

  const threadContextWithoutId: Omit<CommunityThreadContextArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "community_thread_context.v1",
    requestId: plan.requestId,
    communitySourcePlanArtifactId: plan.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    threads: threads.map((thread) => {
      const candidate = candidateByThreadId.get(thread.artifactId);
      if (candidate === undefined) {
        throw new Error("THREAD_ARTIFACT_INVALID: missing community context for thread artifact.");
      }
      return {
        threadArtifactId: thread.artifactId,
        subreddit: candidate.subreddit,
        queryIds: candidate.queryIds,
        queryIntents: candidate.queryIntents,
        dedicated: candidate.dedicated,
        dedicatedRelationshipConfidence: candidate.dedicatedRelationshipConfidence,
        dateConfidence: candidate.dateConfidence,
        relevanceScore: candidate.relevanceScore,
        redditLocalScore: candidate.redditLocalScore,
        selectedForDrill: candidate.selectedForDrill,
        selectionReasons: candidate.selectionReasons,
        contentSafety: { excluded: false },
        provenance: candidate.provenance,
        engagementObservations: candidate.engagementObservations,
        limitations: candidate.limitations,
      };
    }),
    warnings: [],
  };
  const threadContext = CommunityThreadContextArtifactV1Schema.parse({
    ...threadContextWithoutId,
    artifactId: deterministicCommunityThreadContextId(threadContextWithoutId),
  });

  const commentBuilds = commentResults.flatMap((result) => {
    const threadArtifactId = threadIdByUrl.get(result.thread.url);
    if (threadArtifactId === undefined || excludedThreadIds.has(threadArtifactId)) return [];
    return [
      {
        threadArtifactId,
        result: buildCommentCollection({
          requestId: plan.requestId,
          threadArtifactId,
          candidates: result.comments,
        }),
        totalComments: result.totalComments,
        observation: result.observation,
      },
    ];
  });
  const commentCollections = commentBuilds.map((build) => build.result.artifact);
  const commentManifestWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "comment_collection_manifest.v1" as const,
    requestId: plan.requestId,
    threadManifestArtifactId: threadManifest.artifactId,
    collections: commentCollections.map((collection) => ({
      commentCollectionArtifactId: collection.artifactId,
      threadArtifactId: collection.threadArtifactId,
      contentDigest: commentCollectionArtifactDigest(collection),
      relativeArtifactPath: `community/comments/${collection.threadArtifactId}.comment_collection.v1.json`,
    })),
    summary: {
      threadsWithComments: commentCollections.length,
      totalComments: commentCollections.reduce(
        (sum, collection) => sum + collection.comments.length,
        0,
      ),
    },
    warnings: [],
  };
  const commentManifest = CommentCollectionManifestArtifactV1Schema.parse({
    ...commentManifestWithoutId,
    artifactId: deterministicCommentCollectionManifestId(commentManifestWithoutId),
  });
  const commentContextWithoutId: Omit<CommunityCommentContextArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "community_comment_context.v1",
    requestId: plan.requestId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    comments: commentBuilds.flatMap((build) => build.result.contexts),
    threadTotals: commentBuilds.map((build) => ({
      threadArtifactId: build.threadArtifactId,
      ...(build.totalComments === undefined ? {} : { totalKnownComments: build.totalComments }),
      ...(build.observation === undefined ? {} : { observation: build.observation }),
    })),
    warnings: [],
  };
  const commentContext = CommunityCommentContextArtifactV1Schema.parse({
    ...commentContextWithoutId,
    artifactId: deterministicCommunityCommentContextId(commentContextWithoutId),
  });

  const signals = analyzeCommunitySignals({
    request: input.request,
    plan,
    threadManifestArtifactId: threadManifest.artifactId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    threads,
    threadContext,
    commentCollections,
  });
  const completedAt = now();
  const telemetryAttempts = attemptsToTelemetry(attempts);
  const totals = {
    queries: selectedQueries.length,
    redditRssRequests: attempts
      .filter((attempt) => attempt.adapterId === "reddit_rss_search")
      .reduce((sum, attempt) => sum + attempt.requestCount, 0),
    redditListingRequests: attempts
      .filter((attempt) => attempt.adapterId === "reddit_shreddit_listing")
      .reduce((sum, attempt) => sum + attempt.requestCount, 0),
    redditCommentRequests: attempts
      .filter((attempt) => attempt.adapterId === "reddit_shreddit_comments")
      .reduce((sum, attempt) => sum + attempt.requestCount, 0),
    arcticShiftRequests: attempts
      .filter((attempt) => attempt.adapterId === "reddit_arctic_score_backfill")
      .reduce((sum, attempt) => sum + attempt.requestCount, 0),
    rssThreads: [...globalRssThreads, ...targetedRssResults.flatMap((result) => result.threads)]
      .length,
    listingThreads: dedicatedListingResults
      .concat(broadListingResults)
      .reduce((sum, result) => sum + result.threads.length, 0),
    mergedThreads: threads.length,
    duplicateThreadsRemoved: merge.duplicatesRemoved,
    threadsDrilled: commentResults.length,
    commentsAccepted: commentCollections.reduce(
      (sum, collection) => sum + collection.comments.length,
      0,
    ),
    duplicateCommentsRemoved: 0,
    liveEngagementObservations: threadContext.threads.reduce(
      (sum, thread) =>
        sum +
        thread.engagementObservations.filter(
          (observation) => observation.source !== "arctic_shift_archive",
        ).length,
      0,
    ),
    archiveEngagementObservations: threadContext.threads.reduce(
      (sum, thread) =>
        sum +
        thread.engagementObservations.filter(
          (observation) => observation.source === "arctic_shift_archive",
        ).length,
      0,
    ),
    signalsGenerated: signals.signals.length,
    challengesDetected: attempts.filter((attempt) => attempt.outcome === "challenge_detected")
      .length,
    rateLimits: attempts.filter((attempt) => attempt.outcome === "rate_limited").length,
    schemaDrifts: attempts.filter((attempt) => attempt.outcome === "schema_drift").length,
    paidRequests: 0 as const,
    paidCredits: 0 as const,
  };
  const telemetryWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_source_run_telemetry.v1" as const,
    requestId: plan.requestId,
    platform: "reddit" as const,
    communitySourcePlanArtifactId: plan.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    communitySignalsArtifactId: signals.artifactId,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalRuntimeMs: Math.max(0, completedAt.getTime() - startedAt.getTime()),
    attempts: telemetryAttempts,
    totals,
    warnings: [
      `Community runner: ${COMMUNITY_RUNNER_VERSION}.`,
      ...(attempts.some((attempt) => attempt.outcome === "challenge_detected")
        ? ["One or more Reddit server-rendered routes were challenged; no bypass was attempted."]
        : []),
      ...(arctic.attempts.some((attempt) => ["failed", "rate_limited"].includes(attempt.outcome))
        ? ["Arctic Shift engagement backfill degraded; affected engagement remains unknown."]
        : []),
    ],
  };
  const telemetry = CommunitySourceRunTelemetryArtifactV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicCommunityTelemetryId(telemetryWithoutId),
  });

  const usableDiscoveryAttempts = attempts.filter((attempt) =>
    ["reddit_rss_search", "reddit_shreddit_listing"].includes(attempt.adapterId),
  );
  if (
    threads.length === 0 &&
    usableDiscoveryAttempts.length > 0 &&
    usableDiscoveryAttempts.every((attempt) =>
      ["failed", "rate_limited", "challenge_detected", "schema_drift"].includes(attempt.outcome),
    )
  ) {
    throw new Error(
      "REDDIT_ALL_KEYLESS_ROUTES_FAILED: all bounded Reddit discovery routes failed.",
    );
  }

  validateCommunityArtifactSet({
    plan,
    threadManifest,
    threadContext,
    threads,
    commentManifest,
    commentContext,
    commentCollections,
    signals,
    telemetry,
  });
  return {
    plan,
    threadManifest,
    threadContext,
    threads,
    commentManifest,
    commentContext,
    commentCollections,
    signals,
    telemetry,
  };
}
