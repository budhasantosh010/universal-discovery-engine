import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { DeveloperReleaseV1, DeveloperRepositoryV1 } from "../../contracts/developer.js";
import {
  deterministicDeveloperReleaseId,
  deterministicDeveloperRepositoryId,
} from "../../contracts/developer-identity.js";
import type {
  GitHubIssueLike,
  GitHubPullRequest,
  GitHubRelease,
  GitHubRepository,
  GitHubIssueComment,
  GitHubReviewComment,
  GitHubReview,
} from "./github-schemas.js";
import {
  githubRepositoryFromUrl,
  normalizeGitHubRepositoryFullName,
  publicGitHubUrl,
} from "./github-policy.js";
import type { GitHubNormalizedComment, GitHubThreadCandidate } from "./types.js";
import { GitHubDeveloperError } from "./github-errors.js";

function iso(value: string | null | undefined): string | undefined {
  if (value === undefined || value === null || value.length === 0) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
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

function boundedText(
  value: string | null | undefined,
  maximum: number,
): { value?: string; truncated: boolean } {
  if (value === undefined || value === null || value.trim().length === 0)
    return { truncated: false };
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
  const result = (boundary > maximum * 0.6 ? slice.slice(0, boundary + 1) : slice).trim();
  return { value: result, truncated: true };
}

function labelNames(value: Array<string | { name?: string | null | undefined }>): string[] {
  return [
    ...new Set(
      value
        .map((item) => (typeof item === "string" ? item : (item.name ?? "")))
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ].slice(0, 100);
}

function repositoryFromIssue(item: GitHubIssueLike): string | undefined {
  if (item.repository_url !== undefined) {
    const match = /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/?#]+)$/iu.exec(
      item.repository_url,
    );
    if (match?.[1] !== undefined && match[2] !== undefined)
      return normalizeGitHubRepositoryFullName(`${match[1]}/${match[2]}`);
  }
  return githubRepositoryFromUrl(item.html_url);
}

export function assertPublicRepository(repo: GitHubRepository): void {
  if (
    repo.private ||
    (repo.visibility !== undefined && repo.visibility.toLowerCase() !== "public")
  ) {
    throw new GitHubDeveloperError(
      "GITHUB_PRIVATE_RESOURCE_REJECTED",
      "A non-public GitHub repository was rejected before persistence or drill.",
    );
  }
}

export function normalizeRepository(
  repo: GitHubRepository,
  releases: DeveloperReleaseV1[],
  provenance: string[],
): DeveloperRepositoryV1 {
  assertPublicRepository(repo);
  const fullName = normalizeGitHubRepositoryFullName(repo.full_name);
  const url = publicGitHubUrl(repo.html_url);
  if (fullName === undefined || url === undefined)
    throw new GitHubDeveloperError(
      "GITHUB_VALIDATION_FAILED",
      "GitHub repository identity or URL was invalid.",
    );
  return {
    repositoryId: deterministicDeveloperRepositoryId(fullName),
    sourceNativeId: repo.id,
    owner: repo.owner.login,
    name: repo.name,
    fullName,
    url,
    ...(repo.description === undefined || repo.description === null
      ? {}
      : { description: repo.description.slice(0, 10_000) }),
    ...(repo.homepage === undefined ||
    repo.homepage === null ||
    repo.homepage.trim().length === 0 ||
    !/^https?:\/\//iu.test(repo.homepage)
      ? {}
      : { homepage: repo.homepage }),
    ...(repo.language === undefined || repo.language === null
      ? {}
      : { primaryLanguage: repo.language }),
    topics: [...new Set(repo.topics)].slice(0, 100),
    fork: repo.fork,
    archived: repo.archived,
    disabled: repo.disabled,
    visibility: "public",
    ...(repo.stargazers_count === undefined ? {} : { stars: repo.stargazers_count }),
    ...(repo.forks_count === undefined ? {} : { forks: repo.forks_count }),
    ...(repo.subscribers_count === undefined ? {} : { subscribers: repo.subscribers_count }),
    ...(repo.open_issues_count === undefined ? {} : { openIssues: repo.open_issues_count }),
    ...(iso(repo.created_at) === undefined ? {} : { createdAt: iso(repo.created_at) }),
    ...(iso(repo.updated_at) === undefined ? {} : { updatedAt: iso(repo.updated_at) }),
    ...(iso(repo.pushed_at) === undefined ? {} : { pushedAt: iso(repo.pushed_at) }),
    ...(repo.has_issues === undefined ? {} : { hasIssues: repo.has_issues }),
    ...(repo.has_discussions === undefined ? {} : { hasDiscussions: repo.has_discussions }),
    releases,
    trustClassification: "untrusted_public_content",
    provenance: [...new Set(provenance)],
    limitations: [
      "Repository popularity and activity counters are source observations, not purchase intent or market demand.",
    ],
  };
}

export function normalizeRelease(
  repositoryId: string,
  release: GitHubRelease,
  maximumBodyCharacters = 10_000,
): DeveloperReleaseV1 | undefined {
  if (release.draft) return undefined;
  const url = publicGitHubUrl(release.html_url);
  if (url === undefined) return undefined;
  const body = boundedText(release.body, maximumBodyCharacters);
  return {
    releaseId: deterministicDeveloperReleaseId({
      repositoryId,
      sourceNativeId: release.id,
      tagName: release.tag_name,
    }),
    sourceNativeId: release.id,
    tagName: release.tag_name,
    ...(release.name === undefined || release.name === null || release.name.trim().length === 0
      ? {}
      : { name: release.name.slice(0, 1_000) }),
    ...(body.value === undefined ? {} : { bodyExcerpt: body.value }),
    draft: false,
    prerelease: release.prerelease,
    ...(iso(release.created_at) === undefined ? {} : { createdAt: iso(release.created_at) }),
    ...(iso(release.published_at) === undefined ? {} : { publishedAt: iso(release.published_at) }),
    url,
    assetCount: release.assets.length,
    totalKnownDownloadCount: release.assets.reduce(
      (sum, asset) => sum + (asset.download_count ?? 0),
      0,
    ),
    limitations: body.truncated
      ? ["Release body excerpt was truncated to the configured bound."]
      : [],
  };
}

export function normalizeSearchThread(input: {
  item: GitHubIssueLike;
  kind: "issue" | "pull_request";
  queryId: string;
  queryIntent: string;
  method: GitHubThreadCandidate["provenance"][number]["method"];
  observedAt: string;
  configuration: SourceAdapterConfiguration["github"];
}): GitHubThreadCandidate | undefined {
  const repositoryFullName = repositoryFromIssue(input.item);
  const url = publicGitHubUrl(input.item.html_url);
  if (repositoryFullName === undefined || url === undefined) return undefined;
  const body = boundedText(input.item.body, input.configuration.maximumBodyCharacters);
  return {
    sourceNativeId: String(input.item.id),
    repositoryFullName,
    nativeNumber: input.item.number,
    kind: input.kind,
    title: input.item.title.slice(0, 10_000),
    ...(body.value === undefined ? {} : { body: body.value }),
    bodyTruncated: body.truncated,
    state:
      input.item.state === "open" ? "open" : input.item.state === "closed" ? "closed" : "unknown",
    labels: labelNames(input.item.labels),
    ...(input.item.user?.login === undefined ? {} : { authorHandle: input.item.user.login }),
    ...(input.item.author_association === undefined
      ? {}
      : { authorAssociation: input.item.author_association }),
    ...(input.item.locked === undefined ? {} : { locked: input.item.locked }),
    ...(iso(input.item.created_at) === undefined ? {} : { createdAt: iso(input.item.created_at) }),
    ...(iso(input.item.updated_at) === undefined ? {} : { updatedAt: iso(input.item.updated_at) }),
    ...(iso(input.item.closed_at) === undefined ? {} : { closedAt: iso(input.item.closed_at) }),
    url,
    ...(input.item.reactions?.total_count === undefined
      ? {}
      : { reactions: input.item.reactions.total_count }),
    ...(input.item.comments === undefined ? {} : { comments: input.item.comments }),
    queryIds: [input.queryId],
    queryIntents: [input.queryIntent],
    relevanceScore: 0,
    developerLocalScore: 0,
    selectedForDrill: false,
    selectionReasons: [],
    provenance: [
      {
        adapterId: "github_issue_pr_search",
        method: input.method,
        queryId: input.queryId,
        observedAt: input.observedAt,
      },
    ],
    limitations: body.truncated
      ? ["Issue/PR body was truncated at the configured public-content bound."]
      : [],
  };
}

export function applyIssueDetail(
  candidate: GitHubThreadCandidate,
  issue: GitHubIssueLike,
  configuration: SourceAdapterConfiguration["github"],
): GitHubThreadCandidate {
  const body = boundedText(issue.body, configuration.maximumBodyCharacters);
  return {
    ...candidate,
    title: issue.title.slice(0, 10_000),
    ...(body.value === undefined ? {} : { body: body.value }),
    bodyTruncated: body.truncated,
    state: issue.state === "open" ? "open" : issue.state === "closed" ? "closed" : "unknown",
    labels: labelNames(issue.labels),
    ...(issue.user?.login === undefined ? {} : { authorHandle: issue.user.login }),
    ...(issue.author_association === undefined
      ? {}
      : { authorAssociation: issue.author_association }),
    ...(issue.locked === undefined ? {} : { locked: issue.locked }),
    ...(iso(issue.created_at) === undefined ? {} : { createdAt: iso(issue.created_at) }),
    ...(iso(issue.updated_at) === undefined ? {} : { updatedAt: iso(issue.updated_at) }),
    ...(iso(issue.closed_at) === undefined ? {} : { closedAt: iso(issue.closed_at) }),
    ...(issue.reactions?.total_count === undefined
      ? {}
      : { reactions: issue.reactions.total_count }),
    ...(issue.comments === undefined ? {} : { comments: issue.comments }),
    limitations: [
      ...candidate.limitations,
      ...(body.truncated ? ["Detailed issue body was truncated."] : []),
    ],
  };
}

export function applyPullDetail(
  candidate: GitHubThreadCandidate,
  pull: GitHubPullRequest,
  configuration: SourceAdapterConfiguration["github"],
): GitHubThreadCandidate {
  const body = boundedText(pull.body, configuration.maximumBodyCharacters);
  return {
    ...candidate,
    title: pull.title.slice(0, 10_000),
    ...(body.value === undefined ? {} : { body: body.value }),
    bodyTruncated: body.truncated,
    state:
      pull.merged || (pull.merged_at !== null && pull.merged_at !== undefined)
        ? "merged"
        : pull.state === "open"
          ? "open"
          : pull.state === "closed"
            ? "closed"
            : "unknown",
    ...(pull.user?.login === undefined ? {} : { authorHandle: pull.user.login }),
    ...(pull.author_association === undefined
      ? {}
      : { authorAssociation: pull.author_association }),
    ...(pull.locked === undefined ? {} : { locked: pull.locked }),
    ...(pull.draft === undefined ? {} : { draft: pull.draft }),
    ...(pull.base?.repo?.private === true || pull.base?.repo?.full_name === undefined
      ? {}
      : { baseRepositoryFullName: pull.base.repo.full_name }),
    ...(pull.head?.repo?.private === true || pull.head?.repo?.full_name === undefined
      ? {}
      : { headRepositoryFullName: pull.head.repo.full_name }),
    ...(iso(pull.created_at) === undefined ? {} : { createdAt: iso(pull.created_at) }),
    ...(iso(pull.updated_at) === undefined ? {} : { updatedAt: iso(pull.updated_at) }),
    ...(iso(pull.closed_at) === undefined ? {} : { closedAt: iso(pull.closed_at) }),
    ...(iso(pull.merged_at) === undefined ? {} : { mergedAt: iso(pull.merged_at) }),
    ...(pull.comments === undefined
      ? {}
      : { comments: pull.comments + (pull.review_comments ?? 0) }),
    limitations: [
      ...candidate.limitations,
      ...(body.truncated ? ["Detailed pull-request body was truncated."] : []),
      "PR diff/patch content was not fetched.",
    ],
  };
}

function normalizeCommentBody(
  body: string | null | undefined,
  maximum: number,
): { value?: string; truncated: boolean } {
  return boundedText(body, maximum);
}

export function normalizeIssueComment(
  comment: GitHubIssueComment,
  maximum: number,
): GitHubNormalizedComment | undefined {
  const body = normalizeCommentBody(comment.body, maximum);
  if (body.value === undefined) return undefined;
  const url = publicGitHubUrl(comment.html_url);
  return {
    sourceNativeId: String(comment.id),
    kind: "issue_comment",
    body: body.value,
    ...(comment.user?.login === undefined ? {} : { authorHandle: comment.user.login }),
    ...(comment.author_association === undefined
      ? {}
      : { authorAssociation: comment.author_association }),
    ...(iso(comment.created_at) === undefined ? {} : { createdAt: iso(comment.created_at) }),
    ...(iso(comment.updated_at) === undefined ? {} : { updatedAt: iso(comment.updated_at) }),
    ...(url === undefined ? {} : { url }),
    ...(comment.reactions?.total_count === undefined
      ? {}
      : { reactions: comment.reactions.total_count }),
    limitations: body.truncated ? ["Comment body was truncated."] : [],
  };
}

export function normalizeReviewComment(
  comment: GitHubReviewComment,
  maximum: number,
): GitHubNormalizedComment | undefined {
  const base = normalizeIssueComment(comment, maximum);
  if (base === undefined) return undefined;
  return {
    ...base,
    kind: "review_comment",
    ...(comment.path === undefined ? {} : { path: comment.path.slice(0, 2_000) }),
    ...(comment.line === undefined || comment.line === null ? {} : { line: comment.line }),
    ...(comment.start_line === undefined || comment.start_line === null
      ? {}
      : { startLine: comment.start_line }),
    ...(comment.in_reply_to_id === undefined
      ? {}
      : { inReplyToSourceNativeId: String(comment.in_reply_to_id) }),
    limitations: [...base.limitations, "GitHub diff_hunk was deliberately not persisted."],
  };
}

export function normalizeReview(
  review: GitHubReview,
  maximum: number,
): GitHubNormalizedComment | undefined {
  const body = normalizeCommentBody(review.body, maximum);
  if (body.value === undefined) return undefined;
  const url = review.html_url === undefined ? undefined : publicGitHubUrl(review.html_url);
  return {
    sourceNativeId: String(review.id),
    kind: "review",
    body: body.value,
    ...(review.user?.login === undefined ? {} : { authorHandle: review.user.login }),
    ...(review.author_association === undefined
      ? {}
      : { authorAssociation: review.author_association }),
    ...(iso(review.submitted_at) === undefined ? {} : { createdAt: iso(review.submitted_at) }),
    ...(url === undefined ? {} : { url }),
    limitations: [
      "Review body is retained only as bounded untrusted public evidence; review state is source metadata, not identity or buying authority.",
    ],
  };
}
