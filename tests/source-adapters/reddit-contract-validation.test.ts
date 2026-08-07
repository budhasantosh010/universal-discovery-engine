/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from "vitest";
import {
  CommentCollectionManifestArtifactV1Schema,
  CommunityCommentContextArtifactV1Schema,
  CommunitySignalsArtifactV1Schema,
  CommunitySourcePlanArtifactV1Schema,
  CommunitySourceRunTelemetryArtifactV1Schema,
  CommunityThreadContextArtifactV1Schema,
  ThreadManifestArtifactV1Schema,
  communityArtifactDigest,
  deterministicCommentCollectionManifestId,
  deterministicCommunityCommentContextId,
  deterministicCommunitySignalId,
  deterministicCommunitySignalsId,
  deterministicCommunitySourcePlanId,
  deterministicCommunityTelemetryId,
  deterministicCommunityThreadContextId,
  deterministicRedditThreadId,
  deterministicThreadManifestId,
  validateCommunityArtifactSet,
} from "../../src/source-adapters/index.js";
import { ThreadArtifactV1Schema } from "../../src/source-adapters/contracts/universal.js";

function withoutId<T extends { artifactId: string }>(value: T): Omit<T, "artifactId"> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "artifactId")) as Omit<
    T,
    "artifactId"
  >;
}

function validSet() {
  const requestId = "req_contract";
  const planWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_source_plan.v1" as const,
    requestId,
    sourceFamily: "community" as const,
    platform: "reddit" as const,
    temporalWindow: {
      preset: "last_30_days" as const,
      from: "2026-07-08T00:00:00.000Z",
      to: "2026-08-07T00:00:00.000Z",
    },
    queries: [],
    subredditTargets: [],
    policy: {
      depth: "default" as const,
      maximumQueries: 4,
      maximumDiscoveredSubreddits: 8,
      maximumSelectedSubreddits: 5,
      maximumThreads: 50,
      maximumThreadsDrilled: 5,
      maximumCommentsPerThread: 10,
      maximumTotalComments: 80,
    },
    summary: {
      queryCandidates: 0,
      queriesSelected: 0,
      subredditCandidates: 0,
      subredditsSelected: 0,
      dedicatedSubreddits: 0,
      broadSubreddits: 0,
    },
    warnings: [],
  };
  const plan = CommunitySourcePlanArtifactV1Schema.parse({
    ...planWithoutId,
    artifactId: deterministicCommunitySourcePlanId(planWithoutId),
  });
  const thread = ThreadArtifactV1Schema.parse({
    schemaVersion: "1.0",
    artifactKind: "thread.v1",
    artifactId: deterministicRedditThreadId({
      requestId,
      postId: "abc123",
      canonicalUrl: "https://www.reddit.com/r/typescript/comments/abc123/",
    }),
    requestId,
    sourceAdapterId: "reddit_keyless",
    sourceNativeId: "abc123",
    title: "TypeScript pain",
    body: "TypeScript is frustrating.",
    url: "https://www.reddit.com/r/typescript/comments/abc123/",
    createdAt: "2026-08-07T00:00:00.000Z",
    trustClassification: "untrusted_public_content",
    limitations: [],
  });
  const threadManifestWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "thread_manifest.v1" as const,
    requestId,
    sourceFamily: "community" as const,
    sourceAdapterId: "reddit_keyless" as const,
    threadArtifacts: [
      {
        threadArtifactId: thread.artifactId,
        contentDigest: communityArtifactDigest(thread),
        relativeArtifactPath: `community/threads/${thread.artifactId}.thread.v1.json`,
      },
    ],
    summary: { threadCount: 1 },
    warnings: [],
  };
  const threadManifest = ThreadManifestArtifactV1Schema.parse({
    ...threadManifestWithoutId,
    artifactId: deterministicThreadManifestId(threadManifestWithoutId),
  });
  const threadContextWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_thread_context.v1" as const,
    requestId,
    communitySourcePlanArtifactId: plan.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    threads: [
      {
        threadArtifactId: thread.artifactId,
        subreddit: "typescript",
        queryIds: [],
        queryIntents: [],
        dedicated: true,
        dedicatedRelationshipConfidence: 1,
        dateConfidence: 1,
        relevanceScore: 0.8,
        redditLocalScore: 0.9,
        selectedForDrill: false,
        selectionReasons: [],
        contentSafety: { excluded: false },
        provenance: [
          {
            adapterId: "reddit_rss_search",
            method: "subreddit_rss" as const,
            observedAt: "2026-08-07T00:00:00.000Z",
            sourceUrl: "https://www.reddit.com/r/typescript/search.rss?q=typescript",
          },
        ],
        engagementObservations: [],
        limitations: [],
      },
    ],
    warnings: [],
  };
  const threadContext = CommunityThreadContextArtifactV1Schema.parse({
    ...threadContextWithoutId,
    artifactId: deterministicCommunityThreadContextId(threadContextWithoutId),
  });
  const commentManifestWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "comment_collection_manifest.v1" as const,
    requestId,
    threadManifestArtifactId: threadManifest.artifactId,
    collections: [],
    summary: { threadsWithComments: 0, totalComments: 0 },
    warnings: [],
  };
  const commentManifest = CommentCollectionManifestArtifactV1Schema.parse({
    ...commentManifestWithoutId,
    artifactId: deterministicCommentCollectionManifestId(commentManifestWithoutId),
  });
  const commentContextWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_comment_context.v1" as const,
    requestId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    comments: [],
    threadTotals: [],
    warnings: [],
  };
  const commentContext = CommunityCommentContextArtifactV1Schema.parse({
    ...commentContextWithoutId,
    artifactId: deterministicCommunityCommentContextId(commentContextWithoutId),
  });
  const signalsWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_signals.v1" as const,
    requestId,
    platform: "reddit" as const,
    communitySourcePlanArtifactId: plan.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    rulesVersion: "community_signals@1.0.0",
    signals: [],
    summary: {
      threadsAnalyzed: 1,
      commentsAnalyzed: 0,
      uniqueAuthorsObserved: 0,
      painSignals: 0,
      complaintSignals: 0,
      workflowFrictionSignals: 0,
      switchingSignals: 0,
      alternativeSearchSignals: 0,
      recommendationSignals: 0,
      competitorDissatisfactionSignals: 0,
      featureRequestSignals: 0,
      implementationDifficultySignals: 0,
      pricingConcernSignals: 0,
      supportProblemSignals: 0,
      manualWorkaroundSignals: 0,
      independentThreadCount: 0,
    },
    limitations: [],
    warnings: [],
  };
  const signals = CommunitySignalsArtifactV1Schema.parse({
    ...signalsWithoutId,
    artifactId: deterministicCommunitySignalsId(signalsWithoutId),
  });
  const telemetryWithoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_source_run_telemetry.v1" as const,
    requestId,
    platform: "reddit" as const,
    communitySourcePlanArtifactId: plan.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    communitySignalsArtifactId: signals.artifactId,
    startedAt: "2026-08-07T00:00:00.000Z",
    completedAt: "2026-08-07T00:00:01.000Z",
    totalRuntimeMs: 1000,
    attempts: [],
    totals: {
      queries: 0,
      redditRssRequests: 0,
      redditListingRequests: 0,
      redditCommentRequests: 0,
      arcticShiftRequests: 0,
      rssThreads: 1,
      listingThreads: 0,
      mergedThreads: 1,
      duplicateThreadsRemoved: 0,
      threadsDrilled: 0,
      commentsAccepted: 0,
      duplicateCommentsRemoved: 0,
      liveEngagementObservations: 0,
      archiveEngagementObservations: 0,
      signalsGenerated: 0,
      challengesDetected: 0,
      rateLimits: 0,
      schemaDrifts: 0,
      paidRequests: 0 as const,
      paidCredits: 0 as const,
    },
    warnings: [],
  };
  const telemetry = CommunitySourceRunTelemetryArtifactV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicCommunityTelemetryId(telemetryWithoutId),
  });
  return {
    plan,
    threadManifest,
    threadContext,
    threads: [thread],
    commentManifest,
    commentContext,
    commentCollections: [],
    signals,
    telemetry,
  };
}

function reId<T extends { artifactId: string }>(
  value: T,
  compute: (without: Omit<T, "artifactId">) => string,
): T {
  const without = withoutId(value);
  return { ...value, artifactId: compute(without) };
}

describe("C1-J.2 community artifact validation", () => {
  it("accepts a fully cross-linked deterministic artifact set", () => {
    expect(() => validateCommunityArtifactSet(validSet())).not.toThrow();
  });

  it("rejects absolute and path-traversal manifest entries", () => {
    const base = validSet().threadManifest;
    for (const path of ["C:\\secrets\\thread.json", "../../thread.json", "/tmp/thread.json"]) {
      expect(() =>
        ThreadManifestArtifactV1Schema.parse({
          ...base,
          threadArtifacts: [{ ...base.threadArtifacts[0], relativeArtifactPath: path }],
        }),
      ).toThrow(/run-relative|traverse/u);
    }
  });

  it("rejects request mismatch, bad digest and private/unsafe thread URLs", () => {
    const mismatch = validSet();
    mismatch.threads[0] = { ...mismatch.threads[0]!, requestId: "other" };
    expect(() => validateCommunityArtifactSet(mismatch)).toThrow(/COMMUNITY_REQUEST_MISMATCH/u);

    const digest = validSet();
    digest.threadManifest = {
      ...digest.threadManifest,
      threadArtifacts: [
        { ...digest.threadManifest.threadArtifacts[0]!, contentDigest: "0".repeat(64) },
      ],
    };
    digest.threadManifest = reId(digest.threadManifest, deterministicThreadManifestId);
    digest.threadContext = {
      ...digest.threadContext,
      threadManifestArtifactId: digest.threadManifest.artifactId,
    };
    digest.threadContext = reId(digest.threadContext, deterministicCommunityThreadContextId);
    digest.commentManifest = {
      ...digest.commentManifest,
      threadManifestArtifactId: digest.threadManifest.artifactId,
    };
    digest.commentManifest = reId(digest.commentManifest, deterministicCommentCollectionManifestId);
    digest.commentContext = {
      ...digest.commentContext,
      commentCollectionManifestArtifactId: digest.commentManifest.artifactId,
    };
    digest.commentContext = reId(digest.commentContext, deterministicCommunityCommentContextId);
    digest.signals = {
      ...digest.signals,
      threadManifestArtifactId: digest.threadManifest.artifactId,
      commentCollectionManifestArtifactId: digest.commentManifest.artifactId,
    };
    digest.signals = reId(digest.signals, deterministicCommunitySignalsId);
    digest.telemetry = {
      ...digest.telemetry,
      threadManifestArtifactId: digest.threadManifest.artifactId,
      commentCollectionManifestArtifactId: digest.commentManifest.artifactId,
      communitySignalsArtifactId: digest.signals.artifactId,
    };
    digest.telemetry = reId(digest.telemetry, deterministicCommunityTelemetryId);
    expect(() => validateCommunityArtifactSet(digest)).toThrow(/digest mismatch/iu);

    const unsafe = validSet();
    unsafe.threads[0] = { ...unsafe.threads[0]!, url: "http://127.0.0.1/comments/abc123/" };
    unsafe.threadManifest = {
      ...unsafe.threadManifest,
      threadArtifacts: [
        {
          ...unsafe.threadManifest.threadArtifacts[0]!,
          contentDigest: communityArtifactDigest(unsafe.threads[0]),
        },
      ],
    };
    unsafe.threadManifest = reId(unsafe.threadManifest, deterministicThreadManifestId);
    unsafe.threadContext = {
      ...unsafe.threadContext,
      threadManifestArtifactId: unsafe.threadManifest.artifactId,
    };
    unsafe.threadContext = reId(unsafe.threadContext, deterministicCommunityThreadContextId);
    unsafe.commentManifest = {
      ...unsafe.commentManifest,
      threadManifestArtifactId: unsafe.threadManifest.artifactId,
    };
    unsafe.commentManifest = reId(unsafe.commentManifest, deterministicCommentCollectionManifestId);
    unsafe.commentContext = {
      ...unsafe.commentContext,
      commentCollectionManifestArtifactId: unsafe.commentManifest.artifactId,
    };
    unsafe.commentContext = reId(unsafe.commentContext, deterministicCommunityCommentContextId);
    unsafe.signals = {
      ...unsafe.signals,
      threadManifestArtifactId: unsafe.threadManifest.artifactId,
      commentCollectionManifestArtifactId: unsafe.commentManifest.artifactId,
    };
    unsafe.signals = reId(unsafe.signals, deterministicCommunitySignalsId);
    unsafe.telemetry = {
      ...unsafe.telemetry,
      threadManifestArtifactId: unsafe.threadManifest.artifactId,
      commentCollectionManifestArtifactId: unsafe.commentManifest.artifactId,
      communitySignalsArtifactId: unsafe.signals.artifactId,
    };
    unsafe.telemetry = reId(unsafe.telemetry, deterministicCommunityTelemetryId);
    expect(() => validateCommunityArtifactSet(unsafe)).toThrow(/public Reddit URL/u);
  });

  it("rejects orphan comment context and orphan signal support", () => {
    const orphanComment = validSet();
    orphanComment.commentContext = {
      ...orphanComment.commentContext,
      comments: [
        {
          threadArtifactId: orphanComment.threads[0]!.artifactId,
          commentId: "missing_comment",
          limitations: [],
        },
      ],
    };
    orphanComment.commentContext = reId(
      orphanComment.commentContext,
      deterministicCommunityCommentContextId,
    );
    expect(() => validateCommunityArtifactSet(orphanComment)).toThrow(/orphan reference/u);

    const orphanSignal = validSet();
    const signal = {
      signalId: deterministicCommunitySignalId({
        requestId: orphanSignal.plan.requestId,
        type: "pain",
        ruleId: "community.pain.v1",
        supportingThreadArtifactIds: ["missing_thread"],
        supportingCommentIds: [],
      }),
      type: "pain" as const,
      supportingThreadArtifactIds: ["missing_thread"],
      supportingCommentIds: [],
      independentThreadCount: 1,
      independentAuthorCount: 0,
      observedFacts: ["One public thread contained a direct pain phrase."],
      inference: "Some public Reddit discussion may indicate user pain.",
      confidence: 0.6,
      missionRelevance: { relevant: true, score: 0.8, matchedConcepts: ["typescript"] },
      ruleId: "community.pain.v1",
      ruleVersion: "community_signals@1.0.0",
      limitations: [],
    };
    orphanSignal.signals = {
      ...orphanSignal.signals,
      signals: [signal],
      summary: { ...orphanSignal.signals.summary, painSignals: 1, independentThreadCount: 1 },
    };
    orphanSignal.signals = reId(orphanSignal.signals, deterministicCommunitySignalsId);
    orphanSignal.telemetry = {
      ...orphanSignal.telemetry,
      communitySignalsArtifactId: orphanSignal.signals.artifactId,
      totals: { ...orphanSignal.telemetry.totals, signalsGenerated: 1 },
    };
    orphanSignal.telemetry = reId(orphanSignal.telemetry, deterministicCommunityTelemetryId);
    expect(() => validateCommunityArtifactSet(orphanSignal)).toThrow(/orphan thread/u);
  });

  it("rejects prohibited definitive machine inference and impossible telemetry totals", () => {
    const base = validSet();
    const rawSignal = {
      signalId: "s",
      type: "pain",
      supportingThreadArtifactIds: [base.threads[0]!.artifactId],
      supportingCommentIds: [],
      independentThreadCount: 1,
      independentAuthorCount: 0,
      observedFacts: ["A thread described pain."],
      inference: "This proves demand and everyone hates the competitor.",
      confidence: 0.7,
      missionRelevance: { relevant: true, score: 0.8, matchedConcepts: ["typescript"] },
      ruleId: "r",
      ruleVersion: "v1",
      limitations: [],
    };
    expect(() =>
      CommunitySignalsArtifactV1Schema.parse({ ...base.signals, signals: [rawSignal] }),
    ).toThrow(/prohibited definitive/u);

    const totals = validSet();
    totals.telemetry = {
      ...totals.telemetry,
      totals: { ...totals.telemetry.totals, mergedThreads: 99 },
    };
    totals.telemetry = reId(totals.telemetry, deterministicCommunityTelemetryId);
    expect(() => validateCommunityArtifactSet(totals)).toThrow(/totals do not reconcile/u);
  });

  it("schema-enforces zero paid requests and credits", () => {
    const base = validSet();
    expect(() =>
      CommunitySourceRunTelemetryArtifactV1Schema.parse({
        ...base.telemetry,
        totals: { ...base.telemetry.totals, paidRequests: 1 },
      }),
    ).toThrow();
    expect(() =>
      CommunitySourceRunTelemetryArtifactV1Schema.parse({
        ...base.telemetry,
        totals: { ...base.telemetry.totals, paidCredits: 1 },
      }),
    ).toThrow();
  });
});
