import { ProviderHttpError } from "../../../http/provider-http-error.js";

export class RedditAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly outcome: "failed" | "rate_limited" | "challenge_detected" | "schema_drift" = "failed",
  ) {
    super(`${code}: ${message}`);
    this.name = "RedditAdapterError";
  }
}

export function mapRedditHttpError(
  error: unknown,
  prefix: "REDDIT_RSS" | "REDDIT_LISTING" | "REDDIT_COMMENT" | "REDDIT_ARCTIC",
): RedditAdapterError {
  if (error instanceof RedditAdapterError) return error;
  if (error instanceof ProviderHttpError) {
    if (error.details.rateLimited || error.details.statusCode === 429)
      return new RedditAdapterError(
        `${prefix}_RATE_LIMITED`,
        `${prefix} was rate limited.`,
        "rate_limited",
      );
    if (error.code === "PROVIDER_RESPONSE_TOO_LARGE")
      return new RedditAdapterError(
        `${prefix}_RESPONSE_TOO_LARGE`,
        `${prefix} response exceeded the configured byte limit.`,
      );
    if (error.code === "PROVIDER_REQUEST_TIMEOUT")
      return new RedditAdapterError(`${prefix}_TIMEOUT`, `${prefix} timed out.`);
    if (error.details.statusCode === 403)
      return new RedditAdapterError(
        prefix === "REDDIT_RSS" ? "REDDIT_RSS_ACCESS_DENIED" : `${prefix}_CHALLENGE_DETECTED`,
        `${prefix} returned access denied or a challenge.`,
        prefix === "REDDIT_RSS" ? "failed" : "challenge_detected",
      );
  }
  return new RedditAdapterError(`${prefix}_UNAVAILABLE`, `${prefix} could not be completed.`);
}
