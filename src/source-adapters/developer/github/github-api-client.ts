import { setTimeout as delayTimer } from "node:timers/promises";
import type { z } from "zod";
import { ProviderHttpClient, ProviderHttpError } from "../../../http/index.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { GitHubRateLimitSnapshotV1 } from "../../contracts/developer.js";
import { GitHubDeveloperError } from "./github-errors.js";
import { assertGitHubApiUrl } from "./github-policy.js";
import { GitHubRateLimitManager, type GitHubRateResource } from "./github-rate-limit-manager.js";
import {
  GitHubDiscussionGraphQlResponseSchema,
  GitHubIssueCommentsSchema,
  GitHubIssueLikeSchema,
  GitHubIssueSearchResponseSchema,
  GitHubPullRequestSchema,
  GitHubRateLimitResponseSchema,
  GitHubReleasesSchema,
  GitHubRepositorySchema,
  GitHubRepositorySearchResponseSchema,
  GitHubReviewCommentsSchema,
  GitHubReviewsSchema,
  type GitHubRelease,
} from "./github-schemas.js";

export interface GitHubApiClientDependencies {
  fetchImplementation?: typeof fetch;
  delay?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}

export class GitHubApiClient {
  readonly #configuration: SourceAdapterConfiguration["github"];
  readonly #http: ProviderHttpClient;
  readonly #rate: GitHubRateLimitManager;
  readonly #delay: (milliseconds: number) => Promise<void>;
  readonly #cache = new Map<string, Promise<unknown>>();
  #authenticated: boolean;
  #authFailed = false;

  constructor(
    configuration: SourceAdapterConfiguration["github"],
    dependencies: GitHubApiClientDependencies = {},
  ) {
    this.#configuration = configuration;
    this.#delay = dependencies.delay ?? ((milliseconds) => delayTimer(milliseconds));
    this.#authenticated =
      configuration.mode !== "anonymous_only" && configuration.token !== undefined;
    this.#rate = new GitHubRateLimitManager(configuration, dependencies.now ?? Date.now);
    this.#http = new ProviderHttpClient({
      timeoutMs: configuration.requestTimeoutMs,
      maxAttempts: 1,
      concurrency: configuration.apiConcurrency,
      ...(dependencies.fetchImplementation === undefined
        ? {}
        : { fetchImplementation: dependencies.fetchImplementation }),
      delay: () => Promise.resolve(),
      ...(dependencies.now === undefined ? {} : { now: dependencies.now }),
    });
  }

  get accessMode(): "anonymous" | "authenticated_free" {
    return this.#authenticated ? "authenticated_free" : "anonymous";
  }

  get authenticated(): boolean {
    return this.#authenticated;
  }

  get authFailed(): boolean {
    return this.#authFailed;
  }

  rateLimitSnapshots(): GitHubRateLimitSnapshotV1[] {
    return this.#rate.snapshots();
  }

  requestCounts() {
    return this.#rate.counts();
  }

  accessCounts() {
    return this.#rate.accessCounts();
  }

  rateLimitEvents(): number {
    return this.#rate.rateLimitEvents();
  }

  async #request<T>(input: {
    adapterId: string;
    url: string;
    resource: GitHubRateResource;
    schema: { parse(value: unknown): T };
    method?: "GET" | "POST";
    body?: string;
    countBudget?: boolean;
  }): Promise<T> {
    assertGitHubApiUrl(input.url);
    const key = `${input.method ?? "GET"}\n${input.url}\n${input.body ?? ""}\n${this.#authenticated ? "auth" : "anon"}`;
    const existing = this.#cache.get(key);
    if (existing !== undefined) return (await existing) as T;
    const promise = this.#execute(input);
    this.#cache.set(key, promise);
    try {
      return await promise;
    } catch (error) {
      this.#cache.delete(key);
      throw error;
    }
  }

  async #execute<T>(input: {
    adapterId: string;
    url: string;
    resource: GitHubRateResource;
    schema: { parse(value: unknown): T };
    method?: "GET" | "POST";
    body?: string;
    countBudget?: boolean;
  }): Promise<T> {
    let waited = false;
    let authFallbackUsed = false;
    for (;;) {
      if (input.countBudget !== false)
        this.#rate.beforeRequest(input.resource, this.#authenticated);
      let observedHeaders: Headers | undefined;
      let observedSnapshot: GitHubRateLimitSnapshotV1 | undefined;
      let observedStatus = 0;
      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": "Universal-Discovery-Engine/0.1",
        "X-GitHub-Api-Version": this.#configuration.apiVersion,
      };
      if (input.method === "POST") headers["Content-Type"] = "application/json";
      if (this.#authenticated && this.#configuration.token !== undefined)
        headers.Authorization = `Bearer ${this.#configuration.token}`;
      try {
        const response = await this.#http.requestJson({
          providerId: input.adapterId,
          url: input.url,
          method: input.method ?? "GET",
          headers,
          ...(input.body === undefined ? {} : { body: input.body }),
          timeoutMs: this.#configuration.requestTimeoutMs,
          maxResponseBytes: this.#configuration.maximumResponseBytes,
          expectedContentTypes: ["application/json", "application/vnd.github+json"],
          schema: input.schema,
          observeResponseHeaders: ({ statusCode, headers: responseHeaders }) => {
            observedStatus = statusCode;
            observedHeaders = responseHeaders;
            observedSnapshot = this.#rate.observe(responseHeaders, input.resource, statusCode);
          },
        });
        return response.data;
      } catch (error) {
        const provider = error instanceof ProviderHttpError ? error : undefined;
        const status = provider?.details.statusCode ?? observedStatus;
        if (status === 401 && this.#authenticated && !authFallbackUsed) {
          this.#authFailed = true;
          this.#authenticated = false;
          authFallbackUsed = true;
          continue;
        }
        if (
          (status === 403 || status === 429) &&
          observedHeaders !== undefined &&
          observedSnapshot !== undefined
        ) {
          const wait = this.#rate.retryDelay({
            headers: observedHeaders,
            snapshot: observedSnapshot,
            statusCode: status,
          });
          if (!waited && wait !== undefined) {
            waited = true;
            await this.#delay(wait);
            continue;
          }
          const classification = this.#rate.classifyLimited(observedSnapshot);
          throw new GitHubDeveloperError(
            classification === "primary" ? "GITHUB_RATE_LIMITED" : "GITHUB_SECONDARY_RATE_LIMITED",
            classification === "primary"
              ? "GitHub request budget is rate-limited; completed evidence was preserved."
              : "GitHub secondary rate limiting stopped this request lane; completed evidence was preserved.",
            {
              statusCode: status,
              rateLimited: true,
              secondaryRateLimited: classification === "secondary",
              resource: observedSnapshot.resource,
            },
          );
        }
        if (provider?.code === "PROVIDER_REQUEST_TIMEOUT")
          throw new GitHubDeveloperError(
            "GITHUB_TIMEOUT",
            "GitHub request exceeded the configured timeout.",
          );
        if (provider?.code === "PROVIDER_RESPONSE_TOO_LARGE")
          throw new GitHubDeveloperError(
            "GITHUB_RESPONSE_TOO_LARGE",
            "GitHub response exceeded the configured response-size limit.",
          );
        if (provider?.code === "PROVIDER_RESPONSE_INVALID_JSON")
          throw new GitHubDeveloperError("GITHUB_INVALID_JSON", "GitHub returned invalid JSON.");
        if (provider?.code === "PROVIDER_RESPONSE_SCHEMA_MISMATCH")
          throw new GitHubDeveloperError(
            "GITHUB_SCHEMA_DRIFT",
            "GitHub returned an unexpected response shape.",
          );
        if (status === 401)
          throw new GitHubDeveloperError(
            "GITHUB_AUTH_INVALID",
            "Configured GitHub authentication was rejected and anonymous fallback was unavailable.",
            { statusCode: status, authFailed: true },
          );
        if (status === 403)
          throw new GitHubDeveloperError(
            "GITHUB_AUTH_FORBIDDEN",
            "GitHub denied access to the requested public resource.",
            { statusCode: status },
          );
        throw new GitHubDeveloperError(
          "GITHUB_HTTP_ERROR",
          `GitHub request failed${status > 0 ? ` with HTTP ${String(status)}` : ""}.`,
          { ...(status > 0 ? { statusCode: status } : {}) },
        );
      }
    }
  }

  async searchRepositories(query: string, maximum: number) {
    const url = new URL("https://api.github.com/search/repositories");
    url.searchParams.set("q", `${query} is:public`);
    url.searchParams.set("per_page", String(Math.min(100, maximum)));
    return await this.#request({
      adapterId: "github_repository_search",
      url: url.toString(),
      resource: "search",
      schema: GitHubRepositorySearchResponseSchema,
    });
  }

  async searchIssues(input: {
    query: string;
    kind: "issue" | "pr";
    temporalField: "created" | "updated";
    from?: string;
    repository?: string;
    maximum: number;
  }) {
    const url = new URL("https://api.github.com/search/issues");
    const parts = [input.query, `is:${input.kind}`, "is:public"];
    if (input.repository !== undefined) parts.push(`repo:${input.repository}`);
    if (input.from !== undefined) parts.push(`${input.temporalField}:>=${input.from.slice(0, 10)}`);
    url.searchParams.set("q", parts.join(" "));
    url.searchParams.set("sort", input.temporalField);
    url.searchParams.set("order", "desc");
    url.searchParams.set("per_page", String(Math.min(100, input.maximum)));
    return await this.#request({
      adapterId: "github_issue_pr_search",
      url: url.toString(),
      resource: "search",
      schema: GitHubIssueSearchResponseSchema,
    });
  }

  async getRepository(fullName: string) {
    return await this.#request({
      adapterId: "github_repository_metadata",
      url: `https://api.github.com/repos/${encodeURIComponent(fullName.split("/")[0] ?? "")}/${encodeURIComponent(fullName.split("/")[1] ?? "")}`,
      resource: "core",
      schema: GitHubRepositorySchema,
    });
  }

  async getIssue(fullName: string, number: number) {
    return await this.#request({
      adapterId: "github_issue_detail",
      url: `https://api.github.com/repos/${fullName}/issues/${String(number)}`,
      resource: "core",
      schema: GitHubIssueLikeSchema,
    });
  }

  async getPullRequest(fullName: string, number: number) {
    return await this.#request({
      adapterId: "github_pull_request_detail",
      url: `https://api.github.com/repos/${fullName}/pulls/${String(number)}`,
      resource: "core",
      schema: GitHubPullRequestSchema,
    });
  }

  async listIssueComments(fullName: string, number: number, maximum: number) {
    const url = new URL(
      `https://api.github.com/repos/${fullName}/issues/${String(number)}/comments`,
    );
    url.searchParams.set("per_page", String(Math.min(100, maximum)));
    return await this.#request({
      adapterId: "github_issue_comments",
      url: url.toString(),
      resource: "core",
      schema: GitHubIssueCommentsSchema,
    });
  }

  async listReviewComments(fullName: string, number: number, maximum: number) {
    const url = new URL(
      `https://api.github.com/repos/${fullName}/pulls/${String(number)}/comments`,
    );
    url.searchParams.set("per_page", String(Math.min(100, maximum)));
    return await this.#request({
      adapterId: "github_pr_review_comments",
      url: url.toString(),
      resource: "core",
      schema: GitHubReviewCommentsSchema,
    });
  }

  async listReviews(fullName: string, number: number, maximum: number) {
    const url = new URL(`https://api.github.com/repos/${fullName}/pulls/${String(number)}/reviews`);
    url.searchParams.set("per_page", String(Math.min(100, maximum)));
    return await this.#request({
      adapterId: "github_pr_reviews",
      url: url.toString(),
      resource: "core",
      schema: GitHubReviewsSchema,
    });
  }

  async listReleases(fullName: string, maximum: number) {
    const url = new URL(`https://api.github.com/repos/${fullName}/releases`);
    url.searchParams.set("per_page", String(Math.min(100, maximum)));
    return await this.#request({
      adapterId: "github_releases",
      url: url.toString(),
      resource: "core",
      schema: GitHubReleasesSchema,
    });
  }

  async rateLimit() {
    return await this.#request({
      adapterId: "github_rate_limit",
      url: "https://api.github.com/rate_limit",
      resource: "core",
      schema: GitHubRateLimitResponseSchema,
      countBudget: false,
    });
  }

  async discussions(fullName: string, maximum: number) {
    if (!this.#configuration.discussionsEnabled) return undefined;
    if (!this.#authenticated)
      throw new GitHubDeveloperError(
        "GITHUB_DISCUSSIONS_AUTH_MISSING",
        "GitHub Discussions requires configured authenticated-free access.",
      );
    const [owner, name] = fullName.split("/");
    const body = JSON.stringify({
      query:
        "query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){discussions(first:$n,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{id number title body url createdAt updatedAt author{login} category{name} answerChosenAt comments(first:10){nodes{id body url createdAt updatedAt author{login}}}}}}}",
      variables: { owner, name, n: Math.min(10, maximum) },
    });
    return await this.#request({
      adapterId: "github_discussions_graphql",
      url: "https://api.github.com/graphql",
      resource: "graphql",
      method: "POST",
      body,
      schema: GitHubDiscussionGraphQlResponseSchema,
    });
  }
}

export type GitHubRepositoryApi = z.infer<typeof GitHubRepositorySchema>;
export type GitHubIssueApi = z.infer<typeof GitHubIssueLikeSchema>;
export type GitHubPullRequestApi = z.infer<typeof GitHubPullRequestSchema>;
export type GitHubReleaseApi = GitHubRelease;
