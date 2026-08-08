import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  GitHubRateLimitSnapshotV1Schema,
  type GitHubRateLimitSnapshotV1,
} from "../../contracts/developer.js";
import { GitHubDeveloperError } from "./github-errors.js";

export type GitHubRateResource = "core" | "search" | "graphql" | "unknown";

function integerHeader(headers: Headers, name: string): number | undefined {
  const value = Number(headers.get(name));
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

function resourceHeader(headers: Headers, fallback: GitHubRateResource): GitHubRateResource {
  const value = headers.get("x-ratelimit-resource")?.toLowerCase();
  return value === "core" || value === "search" || value === "graphql" ? value : fallback;
}

export class GitHubRateLimitManager {
  readonly #configuration: SourceAdapterConfiguration["github"];
  readonly #now: () => number;
  readonly #snapshots: GitHubRateLimitSnapshotV1[] = [];
  readonly #counts = { core: 0, search: 0, graphql: 0, unknown: 0 };
  readonly #accessCounts = { anonymous: 0, authenticatedFree: 0 };
  #events = 0;

  constructor(configuration: SourceAdapterConfiguration["github"], now: () => number = Date.now) {
    this.#configuration = configuration;
    this.#now = now;
  }

  beforeRequest(resource: GitHubRateResource, authenticated: boolean): void {
    const maximum =
      resource === "search"
        ? authenticated
          ? this.#configuration.maximumAuthenticatedSearchRequests
          : this.#configuration.maximumAnonymousSearchRequests
        : authenticated
          ? this.#configuration.maximumAuthenticatedCoreRequests
          : this.#configuration.maximumAnonymousCoreRequests;
    if (resource !== "graphql" && resource !== "unknown" && this.#counts[resource] >= maximum) {
      this.#events += 1;
      throw new GitHubDeveloperError(
        "GITHUB_RATE_LIMITED",
        `Configured GitHub ${resource} request budget is exhausted.`,
        { resource, rateLimited: true },
      );
    }
    this.#counts[resource] += 1;
    if (authenticated) this.#accessCounts.authenticatedFree += 1;
    else this.#accessCounts.anonymous += 1;
  }

  observe(
    headers: Headers,
    fallbackResource: GitHubRateResource,
    statusCode: number,
  ): GitHubRateLimitSnapshotV1 {
    const resource = resourceHeader(headers, fallbackResource);
    const reset = integerHeader(headers, "x-ratelimit-reset");
    const snapshot = GitHubRateLimitSnapshotV1Schema.parse({
      resource,
      ...(integerHeader(headers, "x-ratelimit-limit") === undefined
        ? {}
        : { limit: integerHeader(headers, "x-ratelimit-limit") }),
      ...(integerHeader(headers, "x-ratelimit-remaining") === undefined
        ? {}
        : { remaining: integerHeader(headers, "x-ratelimit-remaining") }),
      ...(integerHeader(headers, "x-ratelimit-used") === undefined
        ? {}
        : { used: integerHeader(headers, "x-ratelimit-used") }),
      ...(reset === undefined ? {} : { resetAt: new Date(reset * 1000).toISOString() }),
      observedAt: new Date(this.#now()).toISOString(),
    });
    this.#snapshots.push(snapshot);
    if (statusCode === 403 || statusCode === 429) this.#events += 1;
    return snapshot;
  }

  retryDelay(input: {
    headers: Headers;
    snapshot: GitHubRateLimitSnapshotV1;
    statusCode: number;
  }): number | undefined {
    if (input.statusCode !== 403 && input.statusCode !== 429) return undefined;
    const retryAfterSeconds = Number(input.headers.get("retry-after"));
    if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
      const wait = Math.ceil(retryAfterSeconds * 1000);
      return wait <= this.#configuration.maximumRateLimitWaitMs ? wait : undefined;
    }
    if (input.snapshot.remaining === 0 && input.snapshot.resetAt !== undefined) {
      const wait = Math.max(0, Date.parse(input.snapshot.resetAt) - this.#now());
      return wait <= this.#configuration.maximumRateLimitWaitMs ? wait : undefined;
    }
    return undefined;
  }

  classifyLimited(snapshot: GitHubRateLimitSnapshotV1): "primary" | "secondary" {
    return snapshot.remaining === 0 ? "primary" : "secondary";
  }

  snapshots(): GitHubRateLimitSnapshotV1[] {
    return [...this.#snapshots];
  }

  counts(): Readonly<{ core: number; search: number; graphql: number; unknown: number }> {
    return { ...this.#counts };
  }

  accessCounts(): Readonly<{ anonymous: number; authenticatedFree: number }> {
    return { ...this.#accessCounts };
  }

  rateLimitEvents(): number {
    return this.#events;
  }
}
