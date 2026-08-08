export type GitHubDeveloperErrorCode =
  | "GITHUB_PLAN_INVALID"
  | "GITHUB_QUERY_INVALID"
  | "GITHUB_QUERY_EMPTY_AFTER_SANITIZATION"
  | "GITHUB_QUERY_LIMIT_REACHED"
  | "GITHUB_REPOSITORY_TARGET_INVALID"
  | "GITHUB_REPOSITORY_TARGET_LIMIT_REACHED"
  | "GITHUB_AUTH_MISSING"
  | "GITHUB_AUTH_INVALID"
  | "GITHUB_AUTH_FORBIDDEN"
  | "GITHUB_PRIVATE_RESOURCE_REJECTED"
  | "GITHUB_RATE_LIMITED"
  | "GITHUB_SECONDARY_RATE_LIMITED"
  | "GITHUB_TIMEOUT"
  | "GITHUB_HTTP_ERROR"
  | "GITHUB_RESPONSE_TOO_LARGE"
  | "GITHUB_INVALID_JSON"
  | "GITHUB_SCHEMA_DRIFT"
  | "GITHUB_VALIDATION_FAILED"
  | "GITHUB_REPOSITORY_SEARCH_FAILED"
  | "GITHUB_ISSUE_SEARCH_FAILED"
  | "GITHUB_PR_SEARCH_FAILED"
  | "GITHUB_ISSUE_DETAIL_FAILED"
  | "GITHUB_PR_DETAIL_FAILED"
  | "GITHUB_ISSUE_COMMENTS_FAILED"
  | "GITHUB_PR_REVIEW_COMMENTS_FAILED"
  | "GITHUB_PR_REVIEWS_FAILED"
  | "GITHUB_RELEASES_FAILED"
  | "GITHUB_DISCUSSIONS_AUTH_MISSING"
  | "GITHUB_DISCUSSIONS_PERMISSION_DENIED"
  | "GITHUB_DISCUSSIONS_GRAPHQL_FAILED"
  | "GITHUB_ALL_PUBLIC_ROUTES_FAILED";

export class GitHubDeveloperError extends Error {
  constructor(
    readonly code: GitHubDeveloperErrorCode,
    message: string,
    readonly details: {
      statusCode?: number;
      rateLimited?: boolean;
      secondaryRateLimited?: boolean;
      retryAfterMs?: number;
      resource?: "core" | "search" | "graphql" | "unknown";
      authFailed?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "GitHubDeveloperError";
  }
}

export function safeGitHubFailureMessage(error: unknown): string {
  if (error instanceof GitHubDeveloperError) return error.message;
  return "The public GitHub request could not be completed.";
}
