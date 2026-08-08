import {
  CommentCollectionArtifactV1Schema,
  ThreadArtifactV1Schema,
  type CommentCollectionArtifactV1,
  type ThreadArtifactV1,
} from "./universal.js";
import {
  DeveloperCommentCollectionManifestArtifactV1Schema,
  DeveloperCommentMetadataArtifactV1Schema,
  DeveloperRepositoryCollectionArtifactV1Schema,
  DeveloperSignalsArtifactV1Schema,
  DeveloperSourcePlanArtifactV1Schema,
  DeveloperSourceRunTelemetryArtifactV1Schema,
  DeveloperThreadManifestArtifactV1Schema,
  DeveloperThreadMetadataArtifactV1Schema,
  type DeveloperCommentCollectionManifestArtifactV1,
  type DeveloperCommentMetadataArtifactV1,
  type DeveloperRepositoryCollectionArtifactV1,
  type DeveloperSignalsArtifactV1,
  type DeveloperSourcePlanArtifactV1,
  type DeveloperSourceRunTelemetryArtifactV1,
  type DeveloperThreadManifestArtifactV1,
  type DeveloperThreadMetadataArtifactV1,
} from "./developer.js";
import {
  deterministicDeveloperCommentManifestId,
  deterministicDeveloperCommentMetadataId,
  deterministicDeveloperRepositoryCollectionId,
  deterministicDeveloperSignalsId,
  deterministicDeveloperSourcePlanId,
  deterministicDeveloperTelemetryId,
  deterministicDeveloperThreadManifestId,
  deterministicDeveloperThreadMetadataId,
  developerCommentCollectionArtifactDigest,
  developerThreadArtifactDigest,
} from "./developer-identity.js";

const FORBIDDEN_FIELD =
  /(?:^|_)(?:authorization|token|password|privateRepository|rawResponseHeaders|cookie|environment|emailAddress|commitEmail|accessToken|refreshToken)(?:$|_)/iu;

export class DeveloperArtifactValidationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DeveloperArtifactValidationError";
  }
}

function fail(code: string, message: string): never {
  throw new DeveloperArtifactValidationError(code, message);
}

function scanForbidden(value: unknown, path = "artifact"): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanForbidden(entry, `${path}[${String(index)}]`));
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_FIELD.test(key))
      fail("DEVELOPER_PRIVATE_DATA_REJECTED", `Forbidden imported field at ${path}.${key}.`);
    scanForbidden(nested, `${path}.${key}`);
  }
}

function withoutArtifactId<T extends { artifactId: string }>(value: T): Omit<T, "artifactId"> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "artifactId")) as Omit<
    T,
    "artifactId"
  >;
}

function githubUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname.toLowerCase() === "github.com" ||
        url.hostname.toLowerCase() === "www.github.com")
    );
  } catch {
    return false;
  }
}

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}

function validFullName(value: string): boolean {
  const match = /^([^\s/?#\\.][^\s/?#\\]*)\/([^\s/?#\\.][^\s/?#\\]*)$/u.exec(value);
  return (
    match !== null && !value.split("/").some((part) => part === ".." || hasControlCharacters(part))
  );
}

export interface DeveloperArtifactSetInput {
  plan: unknown;
  repositoryCollection: unknown;
  threadManifest: unknown;
  threadMetadata: unknown;
  threads: unknown[];
  commentManifest: unknown;
  commentMetadata: unknown;
  commentCollections: unknown[];
  signals: unknown;
  telemetry: unknown;
}

export interface ValidatedDeveloperArtifactSet {
  plan: DeveloperSourcePlanArtifactV1;
  repositoryCollection: DeveloperRepositoryCollectionArtifactV1;
  threadManifest: DeveloperThreadManifestArtifactV1;
  threadMetadata: DeveloperThreadMetadataArtifactV1;
  threads: ThreadArtifactV1[];
  commentManifest: DeveloperCommentCollectionManifestArtifactV1;
  commentMetadata: DeveloperCommentMetadataArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
  signals: DeveloperSignalsArtifactV1;
  telemetry: DeveloperSourceRunTelemetryArtifactV1;
}

export function validateDeveloperArtifactSet(
  input: DeveloperArtifactSetInput,
): ValidatedDeveloperArtifactSet {
  scanForbidden(input);
  const plan = DeveloperSourcePlanArtifactV1Schema.parse(input.plan);
  const repositoryCollection = DeveloperRepositoryCollectionArtifactV1Schema.parse(
    input.repositoryCollection,
  );
  const threadManifest = DeveloperThreadManifestArtifactV1Schema.parse(input.threadManifest);
  const threadMetadata = DeveloperThreadMetadataArtifactV1Schema.parse(input.threadMetadata);
  const threads = input.threads.map((item) => ThreadArtifactV1Schema.parse(item));
  const commentManifest = DeveloperCommentCollectionManifestArtifactV1Schema.parse(
    input.commentManifest,
  );
  const commentMetadata = DeveloperCommentMetadataArtifactV1Schema.parse(input.commentMetadata);
  const commentCollections = input.commentCollections.map((item) =>
    CommentCollectionArtifactV1Schema.parse(item),
  );
  const signals = DeveloperSignalsArtifactV1Schema.parse(input.signals);
  const telemetry = DeveloperSourceRunTelemetryArtifactV1Schema.parse(input.telemetry);

  const requestId = plan.requestId;
  for (const artifact of [
    repositoryCollection,
    threadManifest,
    threadMetadata,
    ...threads,
    commentManifest,
    commentMetadata,
    ...commentCollections,
    signals,
    telemetry,
  ]) {
    if (artifact.requestId !== requestId)
      fail(
        "DEVELOPER_REQUEST_MISMATCH",
        "All developer artifacts must belong to the same request.",
      );
  }

  if (plan.artifactId !== deterministicDeveloperSourcePlanId(withoutArtifactId(plan)))
    fail("DEVELOPER_SOURCE_PLAN_INVALID", "Deterministic developer plan ID mismatch.");
  if (
    repositoryCollection.artifactId !==
    deterministicDeveloperRepositoryCollectionId(withoutArtifactId(repositoryCollection))
  )
    fail(
      "DEVELOPER_REPOSITORY_COLLECTION_INVALID",
      "Deterministic repository collection ID mismatch.",
    );
  if (
    threadManifest.artifactId !==
    deterministicDeveloperThreadManifestId(withoutArtifactId(threadManifest))
  )
    fail(
      "DEVELOPER_THREAD_MANIFEST_INVALID",
      "Deterministic developer thread manifest ID mismatch.",
    );
  if (
    threadMetadata.artifactId !==
    deterministicDeveloperThreadMetadataId(withoutArtifactId(threadMetadata))
  )
    fail(
      "DEVELOPER_THREAD_METADATA_INVALID",
      "Deterministic developer thread metadata ID mismatch.",
    );
  if (
    commentManifest.artifactId !==
    deterministicDeveloperCommentManifestId(withoutArtifactId(commentManifest))
  )
    fail(
      "DEVELOPER_COMMENT_MANIFEST_INVALID",
      "Deterministic developer comment manifest ID mismatch.",
    );
  if (
    commentMetadata.artifactId !==
    deterministicDeveloperCommentMetadataId(withoutArtifactId(commentMetadata))
  )
    fail(
      "DEVELOPER_COMMENT_METADATA_INVALID",
      "Deterministic developer comment metadata ID mismatch.",
    );
  if (signals.artifactId !== deterministicDeveloperSignalsId(withoutArtifactId(signals)))
    fail("DEVELOPER_SIGNALS_INVALID", "Deterministic developer signals ID mismatch.");
  if (telemetry.artifactId !== deterministicDeveloperTelemetryId(withoutArtifactId(telemetry)))
    fail("DEVELOPER_SOURCE_TELEMETRY_INVALID", "Deterministic developer telemetry ID mismatch.");

  if (repositoryCollection.developerSourcePlanArtifactId !== plan.artifactId)
    fail(
      "DEVELOPER_REPOSITORY_COLLECTION_INVALID",
      "Repository collection references the wrong developer plan.",
    );
  if (
    threadMetadata.developerSourcePlanArtifactId !== plan.artifactId ||
    threadMetadata.repositoryCollectionArtifactId !== repositoryCollection.artifactId ||
    threadMetadata.threadManifestArtifactId !== threadManifest.artifactId
  )
    fail(
      "DEVELOPER_THREAD_METADATA_INVALID",
      "Developer thread metadata references the wrong companion artifact.",
    );
  if (commentManifest.threadManifestArtifactId !== threadManifest.artifactId)
    fail(
      "DEVELOPER_COMMENT_MANIFEST_INVALID",
      "Developer comment manifest references the wrong thread manifest.",
    );
  if (commentMetadata.commentCollectionManifestArtifactId !== commentManifest.artifactId)
    fail(
      "DEVELOPER_COMMENT_METADATA_INVALID",
      "Developer comment metadata references the wrong manifest.",
    );
  if (
    signals.developerSourcePlanArtifactId !== plan.artifactId ||
    signals.repositoryCollectionArtifactId !== repositoryCollection.artifactId ||
    signals.threadManifestArtifactId !== threadManifest.artifactId ||
    signals.commentCollectionManifestArtifactId !== commentManifest.artifactId
  )
    fail("DEVELOPER_SIGNALS_INVALID", "Developer signals reference the wrong companion artifacts.");
  if (
    telemetry.developerSourcePlanArtifactId !== plan.artifactId ||
    telemetry.repositoryCollectionArtifactId !== repositoryCollection.artifactId ||
    telemetry.threadManifestArtifactId !== threadManifest.artifactId ||
    telemetry.commentCollectionManifestArtifactId !== commentManifest.artifactId ||
    telemetry.developerSignalsArtifactId !== signals.artifactId
  )
    fail(
      "DEVELOPER_SOURCE_TELEMETRY_INVALID",
      "Developer telemetry references the wrong companion artifacts.",
    );

  const repositories = new Map(
    repositoryCollection.repositories.map((repo) => [repo.repositoryId, repo]),
  );
  for (const repo of repositoryCollection.repositories) {
    if (
      !validFullName(repo.fullName) ||
      repo.fullName.toLowerCase() !== `${repo.owner}/${repo.name}`.toLowerCase()
    )
      fail("DEVELOPER_REPOSITORY_COLLECTION_INVALID", "Repository identity is invalid.");
    if (!githubUrl(repo.url))
      fail(
        "DEVELOPER_REPOSITORY_COLLECTION_INVALID",
        "Repository URL must be a public github.com URL.",
      );
    for (const release of repo.releases)
      if (!githubUrl(release.url))
        fail(
          "DEVELOPER_REPOSITORY_COLLECTION_INVALID",
          "Release URL must be a public github.com URL.",
        );
  }

  const threadsById = new Map(threads.map((thread) => [thread.artifactId, thread]));
  if (
    threadsById.size !== threads.length ||
    threadManifest.threadArtifacts.length !== threads.length
  )
    fail(
      "DEVELOPER_THREAD_MANIFEST_INVALID",
      "Developer thread manifest and loaded thread set differ.",
    );
  for (const entry of threadManifest.threadArtifacts) {
    const thread = threadsById.get(entry.threadArtifactId);
    if (thread === undefined)
      fail(
        "DEVELOPER_THREAD_MANIFEST_INVALID",
        "Developer thread manifest references a missing thread.",
      );
    if (developerThreadArtifactDigest(thread) !== entry.contentDigest)
      fail("DEVELOPER_THREAD_MANIFEST_INVALID", "Developer thread manifest digest mismatch.");
    if (!githubUrl(thread.url))
      fail("DEVELOPER_THREAD_INVALID", "Developer thread URL must be a public github.com URL.");
    if (thread.body !== undefined && thread.body.length > 50_000)
      fail("DEVELOPER_THREAD_INVALID", "Developer thread body exceeds the GitHub body limit.");
  }
  const metadataThreadIds = new Set<string>();
  for (const metadata of threadMetadata.threads) {
    if (!threadsById.has(metadata.threadArtifactId) || !repositories.has(metadata.repositoryId))
      fail(
        "DEVELOPER_THREAD_METADATA_INVALID",
        "Developer thread metadata contains an orphan reference.",
      );
    if (metadataThreadIds.has(metadata.threadArtifactId))
      fail(
        "DEVELOPER_THREAD_METADATA_INVALID",
        "Every developer thread may have only one metadata record.",
      );
    metadataThreadIds.add(metadata.threadArtifactId);
  }
  if (metadataThreadIds.size !== threads.length)
    fail("DEVELOPER_THREAD_METADATA_INVALID", "Every developer thread must have metadata.");

  const collectionsById = new Map(
    commentCollections.map((collection) => [collection.artifactId, collection]),
  );
  const allCommentIds = new Set<string>();
  let totalComments = 0;
  for (const entry of commentManifest.collections) {
    const collection = collectionsById.get(entry.commentCollectionArtifactId);
    if (
      collection === undefined ||
      collection.threadArtifactId !== entry.threadArtifactId ||
      !threadsById.has(entry.threadArtifactId)
    )
      fail(
        "DEVELOPER_COMMENT_MANIFEST_INVALID",
        "Developer comment manifest contains an orphan or mismatched collection.",
      );
    if (developerCommentCollectionArtifactDigest(collection) !== entry.contentDigest)
      fail("DEVELOPER_COMMENT_MANIFEST_INVALID", "Developer comment manifest digest mismatch.");
    for (const comment of collection.comments) {
      if (comment.body.length > 10_000)
        fail(
          "DEVELOPER_COMMENT_INVALID",
          "Developer comment body exceeds the configured contract maximum.",
        );
      if (allCommentIds.has(comment.commentId))
        fail(
          "DEVELOPER_COMMENT_INVALID",
          "Developer comment IDs must be unique across collections.",
        );
      allCommentIds.add(comment.commentId);
      totalComments += 1;
    }
  }
  if (commentManifest.summary.totalComments !== totalComments)
    fail("DEVELOPER_COMMENT_MANIFEST_INVALID", "Developer comment totals do not reconcile.");
  const metadataCommentIds = new Set<string>();
  for (const metadata of commentMetadata.comments) {
    if (!threadsById.has(metadata.threadArtifactId) || !allCommentIds.has(metadata.commentId))
      fail(
        "DEVELOPER_COMMENT_METADATA_INVALID",
        "Developer comment metadata contains an orphan reference.",
      );
    if (metadata.permalink !== undefined && !githubUrl(metadata.permalink))
      fail(
        "DEVELOPER_COMMENT_METADATA_INVALID",
        "Developer comment permalink must be a public github.com URL.",
      );
    if (metadataCommentIds.has(metadata.commentId))
      fail("DEVELOPER_COMMENT_METADATA_INVALID", "Developer comment metadata IDs must be unique.");
    metadataCommentIds.add(metadata.commentId);
  }
  if (metadataCommentIds.size !== totalComments)
    fail("DEVELOPER_COMMENT_METADATA_INVALID", "Every developer comment must have metadata.");

  for (const signal of signals.signals) {
    for (const repositoryId of signal.repositoryIds)
      if (!repositories.has(repositoryId))
        fail("DEVELOPER_SIGNALS_INVALID", "Developer signal references an orphan repository.");
    for (const threadId of signal.supportingThreadArtifactIds)
      if (!threadsById.has(threadId))
        fail("DEVELOPER_SIGNALS_INVALID", "Developer signal references an orphan thread.");
    for (const commentId of signal.supportingCommentIds)
      if (!allCommentIds.has(commentId))
        fail("DEVELOPER_SIGNALS_INVALID", "Developer signal references an orphan comment.");
  }

  if (
    telemetry.totals.repositoriesAccepted !== repositoryCollection.repositories.length ||
    telemetry.totals.threadsAccepted !== threads.length ||
    telemetry.totals.commentsAccepted !== totalComments ||
    telemetry.totals.releasesAccepted !==
      repositoryCollection.repositories.reduce((sum, repo) => sum + repo.releases.length, 0) ||
    telemetry.totals.signalsGenerated !== signals.signals.length
  )
    fail("DEVELOPER_SOURCE_TELEMETRY_INVALID", "Developer telemetry totals do not reconcile.");
  return {
    plan,
    repositoryCollection,
    threadManifest,
    threadMetadata,
    threads,
    commentManifest,
    commentMetadata,
    commentCollections,
    signals,
    telemetry,
  };
}
