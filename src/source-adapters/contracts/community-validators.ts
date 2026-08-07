import {
  CommentCollectionArtifactV1Schema,
  ThreadArtifactV1Schema,
  type CommentCollectionArtifactV1,
  type ThreadArtifactV1,
} from "./universal.js";
import {
  CommentCollectionManifestArtifactV1Schema,
  CommunityCommentContextArtifactV1Schema,
  CommunitySignalsArtifactV1Schema,
  CommunitySourcePlanArtifactV1Schema,
  CommunitySourceRunTelemetryArtifactV1Schema,
  CommunityThreadContextArtifactV1Schema,
  ThreadManifestArtifactV1Schema,
  type CommentCollectionManifestArtifactV1,
  type CommunityCommentContextArtifactV1,
  type CommunitySignalsArtifactV1,
  type CommunitySourcePlanArtifactV1,
  type CommunitySourceRunTelemetryArtifactV1,
  type CommunityThreadContextArtifactV1,
  type ThreadManifestArtifactV1,
} from "./community.js";
import {
  commentCollectionArtifactDigest,
  deterministicCommentCollectionManifestId,
  deterministicCommunityCommentContextId,
  deterministicCommunitySignalsId,
  deterministicCommunitySourcePlanId,
  deterministicCommunityTelemetryId,
  deterministicCommunityThreadContextId,
  deterministicThreadManifestId,
  threadArtifactDigest,
} from "./community-identity.js";

export interface CommunityArtifactSetInput {
  plan: unknown;
  threadManifest: unknown;
  threadContext: unknown;
  threads: unknown[];
  commentManifest: unknown;
  commentContext: unknown;
  commentCollections: unknown[];
  signals: unknown;
  telemetry: unknown;
}

export interface ValidatedCommunityArtifactSet {
  plan: CommunitySourcePlanArtifactV1;
  threadManifest: ThreadManifestArtifactV1;
  threadContext: CommunityThreadContextArtifactV1;
  threads: ThreadArtifactV1[];
  commentManifest: CommentCollectionManifestArtifactV1;
  commentContext: CommunityCommentContextArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
  signals: CommunitySignalsArtifactV1;
  telemetry: CommunitySourceRunTelemetryArtifactV1;
}

function withoutArtifactId<T extends { artifactId: string }>(value: T): Omit<T, "artifactId"> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "artifactId")) as Omit<
    T,
    "artifactId"
  >;
}

function fail(code: string, message: string): never {
  throw new Error(`${code}: ${message}`);
}
function redditUrl(value: string): boolean {
  const host = new URL(value).hostname.toLowerCase();
  return host === "reddit.com" || host === "www.reddit.com";
}

export function validateCommunityArtifactSet(
  input: CommunityArtifactSetInput,
): ValidatedCommunityArtifactSet {
  const plan = CommunitySourcePlanArtifactV1Schema.parse(input.plan);
  const threadManifest = ThreadManifestArtifactV1Schema.parse(input.threadManifest);
  const threadContext = CommunityThreadContextArtifactV1Schema.parse(input.threadContext);
  const threads = input.threads.map((value) => ThreadArtifactV1Schema.parse(value));
  const commentManifest = CommentCollectionManifestArtifactV1Schema.parse(input.commentManifest);
  const commentContext = CommunityCommentContextArtifactV1Schema.parse(input.commentContext);
  const commentCollections = input.commentCollections.map((value) =>
    CommentCollectionArtifactV1Schema.parse(value),
  );
  const signals = CommunitySignalsArtifactV1Schema.parse(input.signals);
  const telemetry = CommunitySourceRunTelemetryArtifactV1Schema.parse(input.telemetry);

  const requestId = plan.requestId;
  for (const artifact of [
    threadManifest,
    threadContext,
    ...threads,
    commentManifest,
    commentContext,
    ...commentCollections,
    signals,
    telemetry,
  ]) {
    if (artifact.requestId !== requestId)
      fail(
        "COMMUNITY_REQUEST_MISMATCH",
        "All community artifacts must belong to the same request.",
      );
  }
  if (plan.artifactId !== deterministicCommunitySourcePlanId(withoutArtifactId(plan)))
    fail("COMMUNITY_SOURCE_PLAN_INVALID", "Deterministic plan artifact ID mismatch.");
  if (
    threadManifest.artifactId !== deterministicThreadManifestId(withoutArtifactId(threadManifest))
  )
    fail("THREAD_MANIFEST_INVALID", "Deterministic thread manifest ID mismatch.");
  if (
    threadContext.artifactId !==
    deterministicCommunityThreadContextId(withoutArtifactId(threadContext))
  )
    fail("THREAD_MANIFEST_INVALID", "Deterministic thread context ID mismatch.");
  if (
    commentManifest.artifactId !==
    deterministicCommentCollectionManifestId(withoutArtifactId(commentManifest))
  )
    fail("COMMENT_COLLECTION_MANIFEST_INVALID", "Deterministic comment manifest ID mismatch.");
  if (
    commentContext.artifactId !==
    deterministicCommunityCommentContextId(withoutArtifactId(commentContext))
  )
    fail("COMMENT_COLLECTION_MANIFEST_INVALID", "Deterministic comment context ID mismatch.");
  if (signals.artifactId !== deterministicCommunitySignalsId(withoutArtifactId(signals)))
    fail("COMMUNITY_SIGNALS_INVALID", "Deterministic signal artifact ID mismatch.");
  if (telemetry.artifactId !== deterministicCommunityTelemetryId(withoutArtifactId(telemetry)))
    fail("COMMUNITY_SOURCE_TELEMETRY_INVALID", "Deterministic telemetry artifact ID mismatch.");

  if (
    threadContext.communitySourcePlanArtifactId !== plan.artifactId ||
    threadContext.threadManifestArtifactId !== threadManifest.artifactId
  )
    fail("THREAD_MANIFEST_INVALID", "Thread context references do not match plan/manifest.");
  if (commentManifest.threadManifestArtifactId !== threadManifest.artifactId)
    fail(
      "COMMENT_COLLECTION_MANIFEST_INVALID",
      "Comment manifest references the wrong thread manifest.",
    );
  if (commentContext.commentCollectionManifestArtifactId !== commentManifest.artifactId)
    fail("COMMENT_COLLECTION_MANIFEST_INVALID", "Comment context references the wrong manifest.");
  if (
    signals.communitySourcePlanArtifactId !== plan.artifactId ||
    signals.threadManifestArtifactId !== threadManifest.artifactId ||
    signals.commentCollectionManifestArtifactId !== commentManifest.artifactId
  )
    fail("COMMUNITY_SIGNALS_INVALID", "Community signals reference the wrong companion artifacts.");
  if (
    telemetry.communitySourcePlanArtifactId !== plan.artifactId ||
    telemetry.threadManifestArtifactId !== threadManifest.artifactId ||
    telemetry.commentCollectionManifestArtifactId !== commentManifest.artifactId ||
    telemetry.communitySignalsArtifactId !== signals.artifactId
  )
    fail(
      "COMMUNITY_SOURCE_TELEMETRY_INVALID",
      "Community telemetry references the wrong companion artifacts.",
    );

  const threadsById = new Map(threads.map((thread) => [thread.artifactId, thread]));
  if (threadsById.size !== threads.length)
    fail("THREAD_ARTIFACT_INVALID", "Thread artifact IDs must be unique.");
  if (threadManifest.threadArtifacts.length !== threads.length)
    fail("THREAD_MANIFEST_INVALID", "Thread manifest and loaded thread count differ.");
  for (const entry of threadManifest.threadArtifacts) {
    const thread = threadsById.get(entry.threadArtifactId);
    if (thread === undefined)
      fail("THREAD_MANIFEST_INVALID", "Thread manifest references a missing thread artifact.");
    if (threadArtifactDigest(thread) !== entry.contentDigest)
      fail("THREAD_MANIFEST_INVALID", "Thread manifest digest mismatch.");
    if (!redditUrl(thread.url))
      fail("THREAD_ARTIFACT_INVALID", "Community thread URL must be a public Reddit URL.");
  }
  const contextIds = new Set(threadContext.threads.map((entry) => entry.threadArtifactId));
  if (
    contextIds.size !== threads.length ||
    threads.some((thread) => !contextIds.has(thread.artifactId))
  )
    fail("THREAD_MANIFEST_INVALID", "Every thread must have exactly one community context entry.");
  for (const context of threadContext.threads) {
    for (const provenance of context.provenance) {
      const host = new URL(provenance.sourceUrl).hostname.toLowerCase();
      if (!["reddit.com", "www.reddit.com", "arctic-shift.photon-reddit.com"].includes(host))
        fail("THREAD_ARTIFACT_INVALID", "Thread provenance used an unapproved host.");
    }
  }

  const collectionsById = new Map(
    commentCollections.map((collection) => [collection.artifactId, collection]),
  );
  const collectionThreadIds = new Set<string>();
  for (const entry of commentManifest.collections) {
    const collection = collectionsById.get(entry.commentCollectionArtifactId);
    if (collection === undefined)
      fail(
        "COMMENT_COLLECTION_MANIFEST_INVALID",
        "Comment manifest references a missing collection.",
      );
    if (
      !threadsById.has(entry.threadArtifactId) ||
      collection.threadArtifactId !== entry.threadArtifactId
    )
      fail(
        "COMMENT_COLLECTION_INVALID",
        "Comment collection references a missing or mismatched thread.",
      );
    if (commentCollectionArtifactDigest(collection) !== entry.contentDigest)
      fail("COMMENT_COLLECTION_MANIFEST_INVALID", "Comment collection digest mismatch.");
    if (collectionThreadIds.has(entry.threadArtifactId))
      fail(
        "COMMENT_COLLECTION_MANIFEST_INVALID",
        "Only one comment collection is allowed per thread.",
      );
    collectionThreadIds.add(entry.threadArtifactId);
  }
  const commentIds = new Set(
    commentCollections.flatMap((collection) =>
      collection.comments.map((comment) => comment.commentId),
    ),
  );
  for (const context of commentContext.comments) {
    if (!threadsById.has(context.threadArtifactId) || !commentIds.has(context.commentId))
      fail("COMMENT_COLLECTION_INVALID", "Comment context contains an orphan reference.");
    if (context.permalink !== undefined && !redditUrl(context.permalink))
      fail("COMMENT_COLLECTION_INVALID", "Comment permalink must be a public Reddit URL.");
  }
  for (const signal of signals.signals) {
    for (const threadId of signal.supportingThreadArtifactIds)
      if (!threadsById.has(threadId))
        fail("COMMUNITY_SIGNALS_INVALID", "Community signal references an orphan thread.");
    for (const commentId of signal.supportingCommentIds)
      if (!commentIds.has(commentId))
        fail("COMMUNITY_SIGNALS_INVALID", "Community signal references an orphan comment.");
  }
  const commentsAccepted = commentCollections.reduce(
    (sum, collection) => sum + collection.comments.length,
    0,
  );
  if (
    commentManifest.summary.totalComments !== commentsAccepted ||
    telemetry.totals.commentsAccepted !== commentsAccepted ||
    telemetry.totals.mergedThreads !== threads.length ||
    telemetry.totals.signalsGenerated !== signals.signals.length
  )
    fail("COMMUNITY_SOURCE_TELEMETRY_INVALID", "Community totals do not reconcile.");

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
