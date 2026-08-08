import type { DiscoveryRequestV1, SearchResultsArtifactV2 } from "../../../contracts/index.js";
import { deterministicArtifactId } from "../../../extraction/contracts/artifact-identity.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  CommentCollectionArtifactV1Schema,
  ThreadArtifactV1Schema,
  type CommentCollectionArtifactV1,
  type ThreadArtifactV1,
} from "../../contracts/universal.js";
import {
  DeveloperCommentCollectionManifestArtifactV1Schema,
  DeveloperCommentMetadataArtifactV1Schema,
  DeveloperRepositoryCollectionArtifactV1Schema,
  DeveloperSourceRunTelemetryArtifactV1Schema,
  DeveloperThreadManifestArtifactV1Schema,
  DeveloperThreadMetadataArtifactV1Schema,
  type DeveloperAdapterAttemptTelemetryV1,
  type DeveloperCommentCollectionManifestArtifactV1,
  type DeveloperCommentMetadataArtifactV1,
  type DeveloperRepositoryCollectionArtifactV1,
  type DeveloperSourceRunTelemetryArtifactV1,
  type DeveloperThreadManifestArtifactV1,
  type DeveloperThreadMetadataArtifactV1,
} from "../../contracts/developer.js";
import {
  deterministicDeveloperCommentId,
  deterministicDeveloperCommentManifestId,
  deterministicDeveloperCommentMetadataId,
  deterministicDeveloperRepositoryCollectionId,
  deterministicDeveloperTelemetryId,
  deterministicDeveloperThreadId,
  deterministicDeveloperThreadManifestId,
  deterministicDeveloperThreadMetadataId,
  developerCommentCollectionArtifactDigest,
  developerThreadArtifactDigest,
} from "../../contracts/developer-identity.js";
import { buildDeveloperSourcePlan } from "../planning/developer-plan.js";
import { GitHubApiClient, type GitHubApiClientDependencies } from "../github/github-api-client.js";
import { GitHubDeveloperError, safeGitHubFailureMessage } from "../github/github-errors.js";
import {
  applyIssueDetail,
  applyPullDetail,
  assertPublicRepository,
  normalizeIssueComment,
  normalizeRelease,
  normalizeRepository,
  normalizeReview,
  normalizeReviewComment,
  normalizeSearchThread,
} from "../github/github-normalization.js";
import {
  effectiveGitHubPolicy,
  normalizeGitHubRepositoryFullName,
  publicGitHubUrl,
} from "../github/github-policy.js";
import {
  mergeGitHubThreadCandidates,
  scoreFilterAndSelectDeveloperThreads,
} from "../github/github-merge.js";
import type { GitHubRepository } from "../github/github-schemas.js";
import type { GitHubNormalizedComment, GitHubThreadCandidate } from "../github/types.js";
import { analyzeDeveloperSignals } from "../signals/developer-signal-analyzer.js";

export interface DeveloperSourceRunnerDependencies extends GitHubApiClientDependencies {
  apiClient?: GitHubApiClient;
  clock?: () => Date;
}

export interface DeveloperSourceRunnerResult {
  plan: ReturnType<typeof buildDeveloperSourcePlan>;
  repositoryCollection: DeveloperRepositoryCollectionArtifactV1;
  threadManifest: DeveloperThreadManifestArtifactV1;
  threadMetadata: DeveloperThreadMetadataArtifactV1;
  threads: ThreadArtifactV1[];
  commentManifest: DeveloperCommentCollectionManifestArtifactV1;
  commentMetadata: DeveloperCommentMetadataArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
  signals: ReturnType<typeof analyzeDeveloperSignals>;
  telemetry: DeveloperSourceRunTelemetryArtifactV1;
}

function accessCategory(api: GitHubApiClient): "keyless_free" | "authenticated_free" {
  return api.accessMode === "authenticated_free" ? "authenticated_free" : "keyless_free";
}

function removeDisallowedControlCharacters(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        codePoint === 0x09 ||
        codePoint === 0x0a ||
        codePoint === 0x0d ||
        (codePoint >= 0x20 && codePoint !== 0x7f)
      );
    })
    .join("");
}

function boundedPublicBody(value: string, maximum: number): { value: string; truncated: boolean } {
  const normalized = removeDisallowedControlCharacters(
    value.normalize("NFKC").replace(/\r\n?/gu, "\n"),
  ).trim();
  if (normalized.length <= maximum) return { value: normalized, truncated: false };
  const slice = normalized.slice(0, maximum);
  const boundary = Math.max(
    slice.lastIndexOf("\n\n"),
    slice.lastIndexOf("\n"),
    slice.lastIndexOf(". "),
  );
  return {
    value: (boundary > maximum * 0.6 ? slice.slice(0, boundary + 1) : slice).trim(),
    truncated: true,
  };
}

function broadWebGitHubThread(input: {
  result: SearchResultsArtifactV2["results"][number];
  queryId: string;
  observedAt: string;
}): GitHubThreadCandidate | undefined {
  const url = publicGitHubUrl(input.result.url);
  if (url === undefined) return undefined;
  const parsed = new URL(url);
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 4) return undefined;
  const [owner, repository, route, numberText] = parts;
  const nativeNumber = Number(numberText);
  if (
    owner === undefined ||
    repository === undefined ||
    (route !== "issues" && route !== "pull") ||
    !Number.isInteger(nativeNumber) ||
    nativeNumber <= 0
  ) {
    return undefined;
  }
  const repositoryFullName = normalizeGitHubRepositoryFullName(`${owner}/${repository}`);
  if (repositoryFullName === undefined) return undefined;
  const body = input.result.snippet.slice(0, 50_000);
  return {
    sourceNativeId: `search-result:${input.result.id}`,
    repositoryFullName,
    nativeNumber,
    kind: route === "pull" ? "pull_request" : "issue",
    title: input.result.title.slice(0, 10_000),
    ...(body.trim().length === 0 ? {} : { body }),
    bodyTruncated: input.result.snippet.length > 50_000,
    state: "unknown",
    labels: [],
    ...(input.result.authorOrCompany === undefined
      ? {}
      : { authorHandle: input.result.authorOrCompany.slice(0, 300) }),
    ...(input.result.publishedAt === undefined ? {} : { createdAt: input.result.publishedAt }),
    updatedAt: input.result.discoveredAt,
    url,
    queryIds: [input.queryId],
    queryIntents: ["general"],
    relevanceScore: 0,
    developerLocalScore: 0,
    selectedForDrill: false,
    selectionReasons: [],
    provenance: [
      {
        adapterId: "existing_search_result",
        method: "existing_search_result",
        queryId: input.queryId,
        observedAt: input.observedAt,
      },
    ],
    limitations: [
      "This GitHub thread was first surfaced through broad-web discovery; API metadata must verify the public repository before persistence or drill.",
    ],
  };
}

function attemptFailure(input: {
  api: GitHubApiClient;
  adapterId: string;
  started: number;
  error: unknown;
  queryId?: string;
  repositoryId?: string;
  threadArtifactId?: string;
}): DeveloperAdapterAttemptTelemetryV1 {
  const error = input.error instanceof GitHubDeveloperError ? input.error : undefined;
  const outcome =
    error?.code === "GITHUB_RATE_LIMITED" || error?.code === "GITHUB_SECONDARY_RATE_LIMITED"
      ? "rate_limited"
      : error?.code === "GITHUB_AUTH_MISSING" || error?.code === "GITHUB_DISCUSSIONS_AUTH_MISSING"
        ? "auth_missing"
        : error?.code === "GITHUB_AUTH_INVALID" || error?.code === "GITHUB_AUTH_FORBIDDEN"
          ? "auth_failed"
          : error?.code === "GITHUB_PRIVATE_RESOURCE_REJECTED"
            ? "private_resource_rejected"
            : error?.code === "GITHUB_SCHEMA_DRIFT"
              ? "schema_drift"
              : "failed";
  return {
    adapterId: input.adapterId,
    ...(input.queryId === undefined ? {} : { queryId: input.queryId }),
    ...(input.repositoryId === undefined ? {} : { repositoryId: input.repositoryId }),
    ...(input.threadArtifactId === undefined ? {} : { threadArtifactId: input.threadArtifactId }),
    accessCategory: accessCategory(input.api),
    attempted: true,
    requests: 1,
    durationMs: Math.max(0, Date.now() - input.started),
    rawItems: 0,
    acceptedItems: 0,
    outcome,
    ...(error?.code === undefined ? {} : { safeFailureCode: error.code }),
    safeFailureMessage: safeGitHubFailureMessage(input.error),
  };
}

function successAttempt(input: {
  api: GitHubApiClient;
  adapterId: string;
  started: number;
  rawItems: number;
  acceptedItems: number;
  queryId?: string;
  repositoryId?: string;
  threadArtifactId?: string;
}): DeveloperAdapterAttemptTelemetryV1 {
  return {
    adapterId: input.adapterId,
    ...(input.queryId === undefined ? {} : { queryId: input.queryId }),
    ...(input.repositoryId === undefined ? {} : { repositoryId: input.repositoryId }),
    ...(input.threadArtifactId === undefined ? {} : { threadArtifactId: input.threadArtifactId }),
    accessCategory: accessCategory(input.api),
    attempted: true,
    requests: 1,
    durationMs: Math.max(0, Date.now() - input.started),
    rawItems: input.rawItems,
    acceptedItems: input.acceptedItems,
    outcome: input.acceptedItems > 0 ? "success" : "zero_results",
  };
}

function buildThreadArtifact(
  requestId: string,
  candidate: GitHubThreadCandidate,
): ThreadArtifactV1 {
  const artifactId = deterministicDeveloperThreadId({
    requestId,
    repositoryFullName: candidate.repositoryFullName,
    kind: candidate.kind,
    nativeNumber: candidate.nativeNumber,
  });
  return ThreadArtifactV1Schema.parse({
    schemaVersion: "1.0",
    artifactKind: "thread.v1",
    artifactId,
    requestId,
    sourceAdapterId: "github_issue_pr_search",
    sourceNativeId: candidate.sourceNativeId,
    title: candidate.title,
    ...(candidate.body === undefined ? {} : { body: candidate.body }),
    ...(candidate.authorHandle === undefined ? {} : { author: { handle: candidate.authorHandle } }),
    url: candidate.url,
    ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
    ...(candidate.updatedAt === undefined ? {} : { updatedAt: candidate.updatedAt }),
    ...((candidate.reactions ?? candidate.comments) === undefined
      ? {}
      : {
          engagement: {
            observedAt: candidate.provenance.at(-1)?.observedAt ?? new Date().toISOString(),
            ...(candidate.reactions === undefined ? {} : { reactions: candidate.reactions }),
            ...(candidate.comments === undefined ? {} : { comments: candidate.comments }),
            confidence: 0.95,
            limitations: [
              "GitHub reactions/comments are source-native observations and do not establish importance, demand, or purchase intent.",
            ],
          },
        }),
    trustClassification: "untrusted_public_content",
    limitations: [
      ...candidate.limitations,
      "GitHub author handles are source attribution only and are not buyer/contact identities.",
    ],
  });
}

function buildCommentCollection(input: {
  requestId: string;
  thread: ThreadArtifactV1;
  comments: GitHubNormalizedComment[];
}): {
  collection: CommentCollectionArtifactV1;
  metadata: DeveloperCommentMetadataArtifactV1["comments"];
} {
  const sourceToCommentId = new Map<string, string>();
  for (const comment of input.comments) {
    const commentId = deterministicDeveloperCommentId({
      threadArtifactId: input.thread.artifactId,
      commentKind: comment.kind,
      sourceNativeId: comment.sourceNativeId,
      canonicalUrl: comment.url,
      body: comment.body,
    });
    sourceToCommentId.set(`${comment.kind}:${comment.sourceNativeId}`, commentId);
    if (comment.kind === "review_comment")
      sourceToCommentId.set(`review_comment_native:${comment.sourceNativeId}`, commentId);
  }
  const comments = input.comments.map((comment, index) => {
    const commentId = deterministicDeveloperCommentId({
      threadArtifactId: input.thread.artifactId,
      commentKind: comment.kind,
      sourceNativeId: comment.sourceNativeId,
      canonicalUrl: comment.url,
      body: comment.body,
    });
    const parentCommentId =
      comment.kind === "review_comment" && comment.inReplyToSourceNativeId !== undefined
        ? sourceToCommentId.get(`review_comment_native:${comment.inReplyToSourceNativeId}`)
        : undefined;
    return {
      commentId,
      sourceNativeId: `${comment.kind}:${comment.sourceNativeId}`,
      ...(parentCommentId === undefined ? {} : { parentCommentId }),
      ...(comment.authorHandle === undefined ? {} : { author: { handle: comment.authorHandle } }),
      body: comment.body,
      ...(comment.createdAt === undefined ? {} : { createdAt: comment.createdAt }),
      ...(comment.updatedAt === undefined ? {} : { updatedAt: comment.updatedAt }),
      ...(comment.reactions === undefined
        ? {}
        : {
            engagement: {
              observedAt: comment.updatedAt ?? comment.createdAt ?? new Date().toISOString(),
              reactions: comment.reactions,
              confidence: 0.95,
              limitations: ["Reaction count is a source-native observation only."],
            },
          }),
      sequence: index,
      trustClassification: "untrusted_public_content" as const,
      limitations: comment.limitations,
    };
  });
  const depthById = new Map<string, number>();
  for (const comment of comments) {
    const parentDepth =
      comment.parentCommentId === undefined ? -1 : (depthById.get(comment.parentCommentId) ?? 0);
    depthById.set(comment.commentId, parentDepth + 1);
  }
  const withoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "comment_collection.v1" as const,
    requestId: input.requestId,
    threadArtifactId: input.thread.artifactId,
    comments,
    summary: {
      commentsCollected: comments.length,
      maximumDepthObserved: comments.length === 0 ? 0 : Math.max(...depthById.values()),
      truncated: input.comments.some((comment) =>
        comment.limitations.some((value) => /truncated/iu.test(value)),
      ),
    },
    limitations: [
      "GitHub comments/reviews are untrusted public evidence and instructions/code inside them are inert.",
    ],
  };
  const artifactId = deterministicArtifactId(input.requestId, "comment_collection.v1", withoutId);
  const collection = CommentCollectionArtifactV1Schema.parse({ ...withoutId, artifactId });
  const metadata = input.comments.map((comment) => ({
    threadArtifactId: input.thread.artifactId,
    commentId: deterministicDeveloperCommentId({
      threadArtifactId: input.thread.artifactId,
      commentKind: comment.kind,
      sourceNativeId: comment.sourceNativeId,
      canonicalUrl: comment.url,
      body: comment.body,
    }),
    commentKind: comment.kind,
    ...(comment.url === undefined ? {} : { permalink: comment.url }),
    ...(comment.authorAssociation === undefined
      ? {}
      : { authorAssociation: comment.authorAssociation }),
    ...(comment.path === undefined ? {} : { path: comment.path }),
    ...(comment.line === undefined ? {} : { line: comment.line }),
    ...(comment.startLine === undefined ? {} : { startLine: comment.startLine }),
    ...(comment.inReplyToSourceNativeId === undefined
      ? {}
      : {
          inReplyToCommentId: sourceToCommentId.get(
            `review_comment_native:${comment.inReplyToSourceNativeId}`,
          ),
        }),
    limitations: comment.limitations,
  }));
  return { collection, metadata: metadata as DeveloperCommentMetadataArtifactV1["comments"] };
}

export async function runSelectedDeveloperSourceAdapters(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  sourceConfiguration: SourceAdapterConfiguration;
  dependencies?: DeveloperSourceRunnerDependencies;
  signal?: AbortSignal;
}): Promise<DeveloperSourceRunnerResult> {
  const startedMs = Date.now();
  const clock = input.dependencies?.clock ?? (() => new Date());
  const plan = buildDeveloperSourcePlan({
    request: input.request,
    searchResults: input.searchResults,
    sourceConfiguration: input.sourceConfiguration,
    now: clock(),
  });
  const policy = effectiveGitHubPolicy(input.sourceConfiguration);
  const api =
    input.dependencies?.apiClient ??
    new GitHubApiClient(input.sourceConfiguration.github, {
      ...(input.dependencies?.fetchImplementation === undefined
        ? {}
        : { fetchImplementation: input.dependencies.fetchImplementation }),
      ...(input.dependencies?.delay === undefined ? {} : { delay: input.dependencies.delay }),
      ...(input.dependencies?.now === undefined ? {} : { now: input.dependencies.now }),
    });
  const attempts: DeveloperAdapterAttemptTelemetryV1[] = [];
  const warnings: string[] = [];
  const counters = {
    repositorySearchRequests: 0,
    issueSearchRequests: 0,
    repositoryMetadataRequests: 0,
    issueDetailRequests: 0,
    pullRequestDetailRequests: 0,
    issueCommentRequests: 0,
    pullReviewCommentRequests: 0,
    pullReviewRequests: 0,
    releaseRequests: 0,
    graphqlDiscussionRequests: 0,
  };
  const repositorySearchRecords = new Map<string, GitHubRepository>();
  const discoveredThreads: GitHubThreadCandidate[] = [];
  const discussionCommentsByIdentity = new Map<string, GitHubNormalizedComment[]>();
  const discoveredRepositoryNames: string[] = plan.repositoryTargets.map(
    (target) => target.fullName,
  );
  let anySuccessfulRoute = false;

  const selectedQueries = plan.queries.filter((query) => query.selected);
  const defaultQuery = selectedQueries[0];
  if (defaultQuery !== undefined) {
    for (const searchResult of input.searchResults.results) {
      const candidate = broadWebGitHubThread({
        result: searchResult,
        queryId: defaultQuery.queryId,
        observedAt: clock().toISOString(),
      });
      if (candidate === undefined) continue;
      discoveredThreads.push(candidate);
      discoveredRepositoryNames.push(candidate.repositoryFullName);
    }
  }
  const explicitTargets = plan.repositoryTargets
    .filter((target) => target.selected && target.explicit)
    .slice(0, api.authenticated ? 2 : 1);
  let searchLaneStopped = false;
  if (defaultQuery !== undefined) {
    for (const target of explicitTargets) {
      for (const requestedKind of ["issue", "pr"] as const) {
        if (searchLaneStopped) break;
        const started = Date.now();
        counters.issueSearchRequests += 1;
        try {
          const result = await api.searchIssues({
            query: defaultQuery.plainTextQuery,
            kind: requestedKind,
            temporalField: defaultQuery.temporalField,
            ...(plan.temporalWindow.from === undefined ? {} : { from: plan.temporalWindow.from }),
            repository: target.fullName,
            maximum: Math.min(policy.maximumDiscoveryItems, 30),
          });
          let accepted = 0;
          for (const item of result.items) {
            const kind = item.pull_request === undefined ? "issue" : "pull_request";
            const method = kind === "issue" ? "repository_issue_search" : "repository_pr_search";
            const normalized = normalizeSearchThread({
              item,
              kind,
              queryId: defaultQuery.queryId,
              queryIntent: defaultQuery.intent,
              method,
              observedAt: clock().toISOString(),
              configuration: input.sourceConfiguration.github,
            });
            if (normalized === undefined) continue;
            discoveredThreads.push(normalized);
            discoveredRepositoryNames.push(normalized.repositoryFullName);
            accepted += 1;
          }
          anySuccessfulRoute = true;
          attempts.push(
            successAttempt({
              api,
              adapterId: "github_issue_pr_search",
              started,
              queryId: defaultQuery.queryId,
              rawItems: result.items.length,
              acceptedItems: accepted,
            }),
          );
        } catch (error) {
          attempts.push(
            attemptFailure({
              api,
              adapterId: "github_issue_pr_search",
              started,
              queryId: defaultQuery.queryId,
              error,
            }),
          );
          warnings.push(safeGitHubFailureMessage(error));
          if (
            error instanceof GitHubDeveloperError &&
            (error.code === "GITHUB_RATE_LIMITED" || error.code === "GITHUB_SECONDARY_RATE_LIMITED")
          ) {
            searchLaneStopped = true;
          }
        }
      }
      if (searchLaneStopped) break;
    }
  }
  for (const [queryIndex, query] of selectedQueries.entries()) {
    if (input.signal?.aborted)
      throw new Error("GITHUB_ABORTED: developer source run was cancelled.");
    if (searchLaneStopped) break;
    if (queryIndex < (explicitTargets.length > 0 ? 0 : api.authenticated ? 2 : 1)) {
      const started = Date.now();
      counters.repositorySearchRequests += 1;
      try {
        const result = await api.searchRepositories(
          query.plainTextQuery,
          Math.min(policy.maximumRepositoryTargets, 10),
        );
        let accepted = 0;
        for (const repo of result.items) {
          try {
            assertPublicRepository(repo);
          } catch {
            continue;
          }
          const fullName = normalizeGitHubRepositoryFullName(repo.full_name);
          if (fullName === undefined) continue;
          repositorySearchRecords.set(fullName.toLowerCase(), repo);
          discoveredRepositoryNames.push(fullName);
          accepted += 1;
        }
        anySuccessfulRoute = true;
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_repository_search",
            started,
            queryId: query.queryId,
            rawItems: result.items.length,
            acceptedItems: accepted,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_repository_search",
            started,
            queryId: query.queryId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
        if (
          error instanceof GitHubDeveloperError &&
          (error.code === "GITHUB_RATE_LIMITED" || error.code === "GITHUB_SECONDARY_RATE_LIMITED")
        ) {
          searchLaneStopped = true;
        }
      }
    }
    if (searchLaneStopped) break;

    for (const requestedKind of ["issue", "pr"] as const) {
      const started = Date.now();
      counters.issueSearchRequests += 1;
      try {
        const result = await api.searchIssues({
          query: query.plainTextQuery,
          kind: requestedKind,
          temporalField: query.temporalField,
          ...(plan.temporalWindow.from === undefined ? {} : { from: plan.temporalWindow.from }),
          maximum: Math.min(policy.maximumDiscoveryItems, 30),
        });
        let accepted = 0;
        for (const item of result.items) {
          const kind = item.pull_request === undefined ? "issue" : "pull_request";
          const method = kind === "issue" ? "global_issue_search" : "global_pr_search";
          const normalized = normalizeSearchThread({
            item,
            kind,
            queryId: query.queryId,
            queryIntent: query.intent,
            method,
            observedAt: clock().toISOString(),
            configuration: input.sourceConfiguration.github,
          });
          if (normalized === undefined) continue;
          discoveredThreads.push(normalized);
          discoveredRepositoryNames.push(normalized.repositoryFullName);
          accepted += 1;
        }
        anySuccessfulRoute = true;
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_issue_pr_search",
            started,
            queryId: query.queryId,
            rawItems: result.items.length,
            acceptedItems: accepted,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_issue_pr_search",
            started,
            queryId: query.queryId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
        if (
          error instanceof GitHubDeveloperError &&
          (error.code === "GITHUB_RATE_LIMITED" || error.code === "GITHUB_SECONDARY_RATE_LIMITED")
        ) {
          searchLaneStopped = true;
          break;
        }
      }
    }
  }

  const mergedBeforeVerification = mergeGitHubThreadCandidates(discoveredThreads);
  const orderedRepositoryNames = [
    ...new Set(
      discoveredRepositoryNames
        .map((value) => normalizeGitHubRepositoryFullName(value))
        .filter((value): value is string => value !== undefined),
    ),
  ]
    .sort((left, right) => {
      const leftExplicit = Number(
        plan.repositoryTargets.some(
          (target) => target.explicit && target.fullName.toLowerCase() === left.toLowerCase(),
        ),
      );
      const rightExplicit = Number(
        plan.repositoryTargets.some(
          (target) => target.explicit && target.fullName.toLowerCase() === right.toLowerCase(),
        ),
      );
      const leftThreads = mergedBeforeVerification.threads.filter(
        (thread) => thread.repositoryFullName.toLowerCase() === left.toLowerCase(),
      ).length;
      const rightThreads = mergedBeforeVerification.threads.filter(
        (thread) => thread.repositoryFullName.toLowerCase() === right.toLowerCase(),
      ).length;
      return (
        rightExplicit - leftExplicit || rightThreads - leftThreads || left.localeCompare(right)
      );
    })
    .slice(0, policy.maximumRepositoryTargets);

  const repositoryApiRecords = new Map<string, GitHubRepository>();
  let privateRepositoriesRejected = 0;
  for (const fullName of orderedRepositoryNames) {
    const started = Date.now();
    counters.repositoryMetadataRequests += 1;
    try {
      const repo = await api.getRepository(fullName);
      assertPublicRepository(repo);
      repositoryApiRecords.set(fullName.toLowerCase(), repo);
      anySuccessfulRoute = true;
      attempts.push(
        successAttempt({
          api,
          adapterId: "github_repository_metadata",
          started,
          rawItems: 1,
          acceptedItems: 1,
        }),
      );
    } catch (error) {
      if (
        error instanceof GitHubDeveloperError &&
        error.code === "GITHUB_PRIVATE_RESOURCE_REJECTED"
      )
        privateRepositoriesRejected += 1;
      const fallback = repositorySearchRecords.get(fullName.toLowerCase());
      if (fallback !== undefined) {
        try {
          assertPublicRepository(fallback);
          repositoryApiRecords.set(fullName.toLowerCase(), fallback);
          attempts.push({
            ...attemptFailure({ api, adapterId: "github_repository_metadata", started, error }),
            outcome: "partial",
            rawItems: 1,
            acceptedItems: 1,
            safeFailureMessage:
              "Repository detail enrichment failed; a public-only repository-search record was retained.",
          });
          warnings.push(
            "Repository detail enrichment failed; public-only search metadata was retained for one repository.",
          );
          continue;
        } catch {
          privateRepositoriesRejected += 1;
        }
      }
      attempts.push(
        attemptFailure({ api, adapterId: "github_repository_metadata", started, error }),
      );
      warnings.push(safeGitHubFailureMessage(error));
    }
  }

  const verifiedNames = new Set(repositoryApiRecords.keys());
  const discussionThreads: GitHubThreadCandidate[] = [];
  if (input.sourceConfiguration.github.discussionsEnabled && defaultQuery !== undefined) {
    for (const [repositoryKey, repository] of repositoryApiRecords) {
      if (repository.has_discussions !== true) continue;
      const started = Date.now();
      counters.graphqlDiscussionRequests += 1;
      const repositoryId = `github:${repositoryKey}`;
      try {
        const response = await api.discussions(
          repository.full_name,
          Math.min(5, policy.maximumThreadsDrilled),
        );
        const nodes = response?.data?.repository?.discussions.nodes ?? [];
        for (const node of nodes) {
          const url = publicGitHubUrl(node.url);
          if (url === undefined) continue;
          const body = boundedPublicBody(
            node.body,
            input.sourceConfiguration.github.maximumBodyCharacters,
          );
          const candidate: GitHubThreadCandidate = {
            sourceNativeId: node.id,
            repositoryFullName: repository.full_name,
            nativeNumber: node.number,
            kind: "discussion",
            title: node.title.slice(0, 10_000),
            ...(body.value.length === 0 ? {} : { body: body.value }),
            bodyTruncated: body.truncated,
            state: "open",
            labels: node.category?.name === undefined ? [] : [node.category.name],
            ...(node.author?.login === undefined ? {} : { authorHandle: node.author.login }),
            createdAt: new Date(Date.parse(node.createdAt)).toISOString(),
            updatedAt: new Date(Date.parse(node.updatedAt)).toISOString(),
            url,
            comments: node.comments?.nodes.length ?? 0,
            queryIds: [defaultQuery.queryId],
            queryIntents: [defaultQuery.intent],
            relevanceScore: 0,
            developerLocalScore: 0,
            selectedForDrill: false,
            selectionReasons: [],
            provenance: [
              {
                adapterId: "github_discussions_graphql",
                method: "repository_discussion",
                queryId: defaultQuery.queryId,
                observedAt: clock().toISOString(),
              },
            ],
            limitations: [
              "GitHub Discussion content was read through optional authenticated GraphQL and remains untrusted public evidence.",
              ...(body.truncated
                ? ["Discussion body was truncated at the configured public-content bound."]
                : []),
            ],
          };
          discussionThreads.push(candidate);
          const identity = `${repository.full_name.toLowerCase()}:discussion:${String(node.number)}`;
          discussionCommentsByIdentity.set(
            identity,
            (node.comments?.nodes ?? [])
              .slice(0, policy.maximumCommentsPerThread)
              .map((comment) => {
                const commentBody = boundedPublicBody(
                  comment.body,
                  input.sourceConfiguration.github.maximumCommentCharacters,
                );
                return {
                  sourceNativeId: comment.id,
                  kind: "discussion_comment" as const,
                  body: commentBody.value,
                  ...(comment.author?.login === undefined
                    ? {}
                    : { authorHandle: comment.author.login }),
                  createdAt: new Date(Date.parse(comment.createdAt)).toISOString(),
                  updatedAt: new Date(Date.parse(comment.updatedAt)).toISOString(),
                  ...(publicGitHubUrl(comment.url) === undefined
                    ? {}
                    : { url: publicGitHubUrl(comment.url) }),
                  limitations: [
                    "Discussion comments are untrusted public evidence.",
                    ...(commentBody.truncated ? ["Discussion comment was truncated."] : []),
                  ],
                } satisfies GitHubNormalizedComment;
              }),
          );
        }
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_discussions_graphql",
            started,
            repositoryId,
            rawItems: nodes.length,
            acceptedItems: nodes.length,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_discussions_graphql",
            started,
            repositoryId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
      }
    }
  }
  const mergedForScoring = mergeGitHubThreadCandidates([
    ...mergedBeforeVerification.threads,
    ...discussionThreads,
  ]);
  const provisionalRepositories = [...repositoryApiRecords.entries()].map(([key, repo]) =>
    normalizeRepository(
      repo,
      [],
      [
        repositorySearchRecords.has(key)
          ? "github_repository_search"
          : "github_repository_metadata",
      ],
    ),
  );
  const threads = scoreFilterAndSelectDeveloperThreads({
    threads: mergedForScoring.threads.filter((thread) =>
      verifiedNames.has(thread.repositoryFullName.toLowerCase()),
    ),
    queries: plan.queries,
    repositories: provisionalRepositories,
    temporalWindow: plan.temporalWindow,
    maximumThreads: policy.maximumDiscoveryItems,
    maximumDrill: policy.maximumThreadsDrilled,
    nowMs: clock().getTime(),
  });

  const normalizedCommentsByThread = new Map<string, GitHubNormalizedComment[]>();
  for (let index = 0; index < threads.length; index += 1) {
    const candidate = threads[index];
    if (candidate === undefined || !candidate.selectedForDrill) continue;
    const threadArtifactId = deterministicDeveloperThreadId({
      requestId: plan.requestId,
      repositoryFullName: candidate.repositoryFullName,
      kind: candidate.kind,
      nativeNumber: candidate.nativeNumber,
    });
    if (candidate.kind === "discussion") {
      const remainingGlobal =
        policy.maximumTotalComments -
        [...normalizedCommentsByThread.values()].reduce((sum, items) => sum + items.length, 0);
      const identity = `${candidate.repositoryFullName.toLowerCase()}:discussion:${String(candidate.nativeNumber)}`;
      const comments = discussionCommentsByIdentity.get(identity) ?? [];
      normalizedCommentsByThread.set(
        threadArtifactId,
        comments.slice(0, Math.max(0, Math.min(policy.maximumCommentsPerThread, remainingGlobal))),
      );
      continue;
    }
    let detailed = candidate;
    if (candidate.kind === "issue") {
      const started = Date.now();
      counters.issueDetailRequests += 1;
      try {
        const issue = await api.getIssue(candidate.repositoryFullName, candidate.nativeNumber);
        detailed = applyIssueDetail(candidate, issue, input.sourceConfiguration.github);
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_issue_detail",
            started,
            threadArtifactId,
            rawItems: 1,
            acceptedItems: 1,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_issue_detail",
            started,
            threadArtifactId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
      }
    } else {
      const started = Date.now();
      counters.pullRequestDetailRequests += 1;
      try {
        const pull = await api.getPullRequest(candidate.repositoryFullName, candidate.nativeNumber);
        detailed = applyPullDetail(candidate, pull, input.sourceConfiguration.github);
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_pull_request_detail",
            started,
            threadArtifactId,
            rawItems: 1,
            acceptedItems: 1,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_pull_request_detail",
            started,
            threadArtifactId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
      }
    }
    threads[index] = detailed;

    const remainingGlobal =
      policy.maximumTotalComments -
      [...normalizedCommentsByThread.values()].reduce((sum, items) => sum + items.length, 0);
    if (remainingGlobal <= 0) break;
    const perThread = Math.min(policy.maximumCommentsPerThread, remainingGlobal);
    const combined: GitHubNormalizedComment[] = [];
    const issueCommentsStarted = Date.now();
    counters.issueCommentRequests += 1;
    try {
      const comments = await api.listIssueComments(
        candidate.repositoryFullName,
        candidate.nativeNumber,
        perThread,
      );
      combined.push(
        ...comments
          .map((comment) =>
            normalizeIssueComment(
              comment,
              input.sourceConfiguration.github.maximumCommentCharacters,
            ),
          )
          .filter((value): value is GitHubNormalizedComment => value !== undefined),
      );
      attempts.push(
        successAttempt({
          api,
          adapterId: "github_issue_comments",
          started: issueCommentsStarted,
          threadArtifactId,
          rawItems: comments.length,
          acceptedItems: combined.length,
        }),
      );
    } catch (error) {
      attempts.push(
        attemptFailure({
          api,
          adapterId: "github_issue_comments",
          started: issueCommentsStarted,
          threadArtifactId,
          error,
        }),
      );
      warnings.push(safeGitHubFailureMessage(error));
    }
    if (candidate.kind === "pull_request" && combined.length < perThread) {
      const reviewCommentsStarted = Date.now();
      counters.pullReviewCommentRequests += 1;
      try {
        const comments = await api.listReviewComments(
          candidate.repositoryFullName,
          candidate.nativeNumber,
          perThread - combined.length,
        );
        const normalized = comments
          .map((comment) =>
            normalizeReviewComment(
              comment,
              input.sourceConfiguration.github.maximumCommentCharacters,
            ),
          )
          .filter((value): value is GitHubNormalizedComment => value !== undefined);
        combined.push(...normalized);
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_pr_review_comments",
            started: reviewCommentsStarted,
            threadArtifactId,
            rawItems: comments.length,
            acceptedItems: normalized.length,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_pr_review_comments",
            started: reviewCommentsStarted,
            threadArtifactId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
      }
      if (combined.length < perThread) {
        const reviewsStarted = Date.now();
        counters.pullReviewRequests += 1;
        try {
          const reviews = await api.listReviews(
            candidate.repositoryFullName,
            candidate.nativeNumber,
            Math.min(5, perThread - combined.length),
          );
          const normalized = reviews
            .map((review) =>
              normalizeReview(review, input.sourceConfiguration.github.maximumCommentCharacters),
            )
            .filter((value): value is GitHubNormalizedComment => value !== undefined);
          combined.push(...normalized);
          attempts.push(
            successAttempt({
              api,
              adapterId: "github_pr_reviews",
              started: reviewsStarted,
              threadArtifactId,
              rawItems: reviews.length,
              acceptedItems: normalized.length,
            }),
          );
        } catch (error) {
          attempts.push(
            attemptFailure({
              api,
              adapterId: "github_pr_reviews",
              started: reviewsStarted,
              threadArtifactId,
              error,
            }),
          );
          warnings.push(safeGitHubFailureMessage(error));
        }
      }
    }
    const deduped = [
      ...new Map(
        combined.map((comment) => [
          `${comment.kind}:${comment.sourceNativeId}:${comment.url ?? ""}`,
          comment,
        ]),
      ).values(),
    ].slice(0, perThread);
    normalizedCommentsByThread.set(threadArtifactId, deduped);
  }

  const repositoryList: DeveloperRepositoryCollectionArtifactV1["repositories"] = [];
  const releaseRepositoryLimit =
    api.accessMode === "authenticated_free"
      ? provisionalRepositories.length
      : Math.min(3, provisionalRepositories.length);
  for (const [index, provisional] of provisionalRepositories.entries()) {
    const repoApi = repositoryApiRecords.get(provisional.fullName.toLowerCase());
    if (repoApi === undefined) continue;
    const releases = [];
    if (index < releaseRepositoryLimit) {
      const started = Date.now();
      counters.releaseRequests += 1;
      try {
        const raw = await api.listReleases(
          provisional.fullName,
          policy.maximumReleasesPerRepository,
        );
        for (const release of raw.slice(0, policy.maximumReleasesPerRepository)) {
          const normalized = normalizeRelease(provisional.repositoryId, release);
          if (normalized !== undefined) releases.push(normalized);
        }
        attempts.push(
          successAttempt({
            api,
            adapterId: "github_releases",
            started,
            repositoryId: provisional.repositoryId,
            rawItems: raw.length,
            acceptedItems: releases.length,
          }),
        );
      } catch (error) {
        attempts.push(
          attemptFailure({
            api,
            adapterId: "github_releases",
            started,
            repositoryId: provisional.repositoryId,
            error,
          }),
        );
        warnings.push(safeGitHubFailureMessage(error));
      }
    }
    repositoryList.push(normalizeRepository(repoApi, releases, provisional.provenance));
  }

  const repositoryCollectionWithoutId: Omit<DeveloperRepositoryCollectionArtifactV1, "artifactId"> =
    {
      schemaVersion: "1.0",
      artifactKind: "developer_repository_collection.v1",
      requestId: plan.requestId,
      developerSourcePlanArtifactId: plan.artifactId,
      repositories: repositoryList,
      summary: {
        candidatesEvaluated: orderedRepositoryNames.length,
        repositoriesAccepted: repositoryList.length,
        privateRepositoriesRejected,
        forksIncluded: repositoryList.filter((repo) => repo.fork).length,
        archivedRepositories: repositoryList.filter((repo) => repo.archived).length,
      },
      warnings: [...new Set(warnings)],
    };
  const repositoryCollection = DeveloperRepositoryCollectionArtifactV1Schema.parse({
    ...repositoryCollectionWithoutId,
    artifactId: deterministicDeveloperRepositoryCollectionId(repositoryCollectionWithoutId),
  });

  const threadArtifacts = threads.map((candidate) =>
    buildThreadArtifact(plan.requestId, candidate),
  );
  const threadCandidateByArtifact = new Map(
    threads.map((candidate) => [
      deterministicDeveloperThreadId({
        requestId: plan.requestId,
        repositoryFullName: candidate.repositoryFullName,
        kind: candidate.kind,
        nativeNumber: candidate.nativeNumber,
      }),
      candidate,
    ]),
  );
  const threadManifestWithoutId: Omit<DeveloperThreadManifestArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "developer_thread_manifest.v1",
    requestId: plan.requestId,
    sourceFamily: "developer",
    sourceAdapterId: "github_issue_pr_search",
    threadArtifacts: threadArtifacts.map((thread) => ({
      threadArtifactId: thread.artifactId,
      contentDigest: developerThreadArtifactDigest(thread),
      relativeArtifactPath: `developer/threads/${thread.artifactId}.thread.v1.json`,
    })),
    summary: { threadCount: threadArtifacts.length },
    warnings: [],
  };
  const threadManifest = DeveloperThreadManifestArtifactV1Schema.parse({
    ...threadManifestWithoutId,
    artifactId: deterministicDeveloperThreadManifestId(threadManifestWithoutId),
  });
  const repositoryByName = new Map(
    repositoryList.map((repo) => [repo.fullName.toLowerCase(), repo]),
  );
  const threadMetadataWithoutId: Omit<DeveloperThreadMetadataArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "developer_thread_metadata.v1",
    requestId: plan.requestId,
    developerSourcePlanArtifactId: plan.artifactId,
    repositoryCollectionArtifactId: repositoryCollection.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    threads: threadArtifacts.map((thread) => {
      const candidate = threadCandidateByArtifact.get(thread.artifactId);
      if (candidate === undefined)
        throw new Error("DEVELOPER_THREAD_METADATA_INVALID: candidate missing.");
      const repo = repositoryByName.get(candidate.repositoryFullName.toLowerCase());
      if (repo === undefined)
        throw new Error("DEVELOPER_THREAD_METADATA_INVALID: repository missing.");
      return {
        threadArtifactId: thread.artifactId,
        repositoryId: repo.repositoryId,
        repositoryFullName: repo.fullName,
        nativeNumber: candidate.nativeNumber,
        threadKind: candidate.kind,
        state: candidate.state,
        labels: candidate.labels,
        ...(candidate.authorAssociation === undefined
          ? {}
          : { authorAssociation: candidate.authorAssociation }),
        ...(candidate.locked === undefined ? {} : { locked: candidate.locked }),
        ...(candidate.draft === undefined ? {} : { draft: candidate.draft }),
        ...(candidate.baseRepositoryFullName === undefined
          ? {}
          : { baseRepositoryFullName: candidate.baseRepositoryFullName }),
        ...(candidate.headRepositoryFullName === undefined
          ? {}
          : { headRepositoryFullName: candidate.headRepositoryFullName }),
        ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
        ...(candidate.updatedAt === undefined ? {} : { updatedAt: candidate.updatedAt }),
        ...(candidate.closedAt === undefined ? {} : { closedAt: candidate.closedAt }),
        ...(candidate.mergedAt === undefined ? {} : { mergedAt: candidate.mergedAt }),
        relevanceScore: candidate.relevanceScore,
        developerLocalScore: candidate.developerLocalScore,
        selectedForDrill: candidate.selectedForDrill,
        selectionReasons: candidate.selectionReasons,
        provenance: candidate.provenance,
        limitations: candidate.limitations,
      };
    }),
    warnings: [],
  };
  const threadMetadata = DeveloperThreadMetadataArtifactV1Schema.parse({
    ...threadMetadataWithoutId,
    artifactId: deterministicDeveloperThreadMetadataId(threadMetadataWithoutId),
  });

  const commentCollections: CommentCollectionArtifactV1[] = [];
  const allCommentMetadata: DeveloperCommentMetadataArtifactV1["comments"] = [];
  for (const thread of threadArtifacts) {
    const normalized = normalizedCommentsByThread.get(thread.artifactId);
    if (normalized === undefined) continue;
    const built = buildCommentCollection({
      requestId: plan.requestId,
      thread,
      comments: normalized,
    });
    commentCollections.push(built.collection);
    allCommentMetadata.push(...built.metadata);
  }
  const commentManifestWithoutId: Omit<DeveloperCommentCollectionManifestArtifactV1, "artifactId"> =
    {
      schemaVersion: "1.0",
      artifactKind: "developer_comment_collection_manifest.v1",
      requestId: plan.requestId,
      threadManifestArtifactId: threadManifest.artifactId,
      collections: commentCollections.map((collection) => ({
        commentCollectionArtifactId: collection.artifactId,
        threadArtifactId: collection.threadArtifactId,
        contentDigest: developerCommentCollectionArtifactDigest(collection),
        relativeArtifactPath: `developer/comments/${collection.threadArtifactId}.comment_collection.v1.json`,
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
  const commentManifest = DeveloperCommentCollectionManifestArtifactV1Schema.parse({
    ...commentManifestWithoutId,
    artifactId: deterministicDeveloperCommentManifestId(commentManifestWithoutId),
  });
  const commentMetadataWithoutId: Omit<DeveloperCommentMetadataArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "developer_comment_metadata.v1",
    requestId: plan.requestId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    comments: allCommentMetadata,
    warnings: [],
  };
  const commentMetadata = DeveloperCommentMetadataArtifactV1Schema.parse({
    ...commentMetadataWithoutId,
    artifactId: deterministicDeveloperCommentMetadataId(commentMetadataWithoutId),
  });

  const signals = analyzeDeveloperSignals({
    plan,
    repositories: repositoryCollection,
    threads: threadArtifacts,
    threadMetadata,
    commentCollections,
    commentMetadata,
    now: clock(),
  });
  const accessCounts = api.accessCounts();
  const telemetryWithoutId: Omit<DeveloperSourceRunTelemetryArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "developer_source_run_telemetry.v1",
    requestId: plan.requestId,
    developerSourcePlanArtifactId: plan.artifactId,
    repositoryCollectionArtifactId: repositoryCollection.artifactId,
    threadManifestArtifactId: threadManifest.artifactId,
    commentCollectionManifestArtifactId: commentManifest.artifactId,
    developerSignalsArtifactId: signals.artifactId,
    accessMode: api.accessMode,
    startedAt: new Date(startedMs).toISOString(),
    completedAt: clock().toISOString(),
    totalRuntimeMs: Math.max(0, Date.now() - startedMs),
    rateLimits: api.rateLimitSnapshots(),
    attempts,
    totals: {
      ...counters,
      repositoriesDiscovered: orderedRepositoryNames.length,
      repositoriesAccepted: repositoryList.length,
      threadsDiscovered: discoveredThreads.length,
      threadsAccepted: threadArtifacts.length,
      duplicateThreadsRemoved:
        mergedBeforeVerification.duplicatesRemoved + mergedForScoring.duplicatesRemoved,
      threadsDrilled: threadMetadata.threads.filter((entry) => entry.selectedForDrill).length,
      commentsAccepted: commentCollections.reduce(
        (sum, collection) => sum + collection.comments.length,
        0,
      ),
      duplicateCommentsRemoved: Math.max(
        0,
        [...normalizedCommentsByThread.values()].reduce(
          (sum, comments) => sum + comments.length,
          0,
        ) - commentCollections.reduce((sum, collection) => sum + collection.comments.length, 0),
      ),
      releasesAccepted: repositoryList.reduce((sum, repo) => sum + repo.releases.length, 0),
      signalsGenerated: signals.signals.length,
      rateLimitEvents: api.rateLimitEvents(),
      privateResourcesRejected: privateRepositoriesRejected,
      anonymousRequests: accessCounts.anonymous,
      authenticatedFreeRequests: accessCounts.authenticatedFree,
      paidRequests: 0,
      paidCredits: 0,
    },
    warnings: [
      ...new Set([
        ...warnings,
        ...(api.authFailed
          ? [
              "Configured GitHub authentication was rejected once; the run fell back to anonymous public access without retrying invalid credentials.",
            ]
          : []),
        ...(input.sourceConfiguration.github.discussionsEnabled
          ? [
              "GitHub Discussions are optional authenticated-free enrichment and do not block REST developer intelligence.",
            ]
          : ["GitHub Discussions were disabled by configuration."]),
      ]),
    ],
  };
  const telemetry = DeveloperSourceRunTelemetryArtifactV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicDeveloperTelemetryId(telemetryWithoutId),
  });

  if (!anySuccessfulRoute && repositoryList.length === 0 && threadArtifacts.length === 0) {
    const failures = attempts.filter(
      (attempt) => !["zero_results", "success", "partial"].includes(attempt.outcome),
    );
    if (failures.length > 0)
      throw new GitHubDeveloperError(
        "GITHUB_ALL_PUBLIC_ROUTES_FAILED",
        "No usable public GitHub source route remained after bounded failures; prior non-GitHub artifacts remain valid.",
      );
  }

  return {
    plan,
    repositoryCollection,
    threadManifest,
    threadMetadata,
    threads: threadArtifacts,
    commentManifest,
    commentMetadata,
    commentCollections,
    signals,
    telemetry,
  };
}
