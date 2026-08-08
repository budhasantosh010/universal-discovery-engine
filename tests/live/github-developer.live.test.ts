import { describe, expect, it } from "vitest";
import { runDiscovery } from "../../src/runner/index.js";
import {
  GitHubApiClient,
  GitHubDeveloperError,
  parseSourceAdapterConfiguration,
  runSelectedDeveloperSourceAdapters,
  validateDeveloperArtifactSet,
} from "../../src/source-adapters/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

const runLive = process.env["RUN_LIVE_GITHUB_TESTS"] === "1";
const describeLive = runLive ? describe.sequential : describe.skip;
const repository =
  process.env["DISCOVERY_TEST_GITHUB_REPOSITORY"]?.trim() || "microsoft/TypeScript";
const query = process.env["DISCOVERY_TEST_GITHUB_QUERY"]?.trim() || "TypeScript compiler";

function configuration() {
  return parseSourceAdapterConfiguration({
    ...process.env,
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "developer",
    DISCOVERY_GITHUB_ENABLED: "true",
    DISCOVERY_GITHUB_MODE: process.env["DISCOVERY_GITHUB_TOKEN"]
      ? "authenticated_if_configured"
      : "anonymous_only",
    DISCOVERY_GITHUB_DEPTH: "quick",
    DISCOVERY_GITHUB_MAX_QUERIES: "2",
    DISCOVERY_GITHUB_MAX_REPOSITORY_TARGETS: "5",
    DISCOVERY_GITHUB_MAX_DISCOVERY_ITEMS: "15",
    DISCOVERY_GITHUB_MAX_THREAD_DRILL_QUICK: "3",
    DISCOVERY_GITHUB_MAX_COMMENTS_PER_THREAD: "10",
    DISCOVERY_GITHUB_MAX_COMMENTS_TOTAL: "30",
    DISCOVERY_GITHUB_MAX_RELEASES_PER_REPO: "3",
    DISCOVERY_GITHUB_MAX_ANON_SEARCH_REQUESTS: "6",
    DISCOVERY_GITHUB_MAX_ANON_CORE_REQUESTS: "24",
    DISCOVERY_GITHUB_REQUEST_TIMEOUT_MS: "20000",
    DISCOVERY_GITHUB_MAX_RATE_LIMIT_WAIT_MS: "15000",
    DISCOVERY_GITHUB_DISCUSSIONS_ENABLED: "false",
    DISCOVERY_GITHUB_PUBLIC_ONLY: "true",
    DISCOVERY_GITHUB_ALLOW_GH_CLI_TOKEN: "false",
  });
}

function isRateLimit(error: unknown): boolean {
  return (
    error instanceof GitHubDeveloperError &&
    (error.code === "GITHUB_RATE_LIMITED" || error.code === "GITHUB_SECONDARY_RATE_LIMITED")
  );
}

describeLive("C1-J.3 GitHub public live proofs", () => {
  it("reads one known public repository and rate-limit metadata without GitHub writes", async () => {
    const api = new GitHubApiClient(configuration().github);
    const rate = await api.rateLimit();
    expect(rate.resources ?? rate.rate).toBeDefined();
    const repo = await api.getRepository(repository);
    expect(repo.private).toBe(false);
    if (repo.visibility !== undefined) expect(repo.visibility).toBe("public");
    expect(repo.html_url).toContain("github.com/");
    expect(repo.stargazers_count).toBeGreaterThanOrEqual(0);
    expect(repo.forks_count).toBeGreaterThanOrEqual(0);
  });

  it("performs anonymous-or-authenticated-free issue/PR search and exact bounded comment drills", async () => {
    const api = new GitHubApiClient(configuration().github);
    let issueSearch;
    try {
      issueSearch = await api.searchIssues({
        query,
        kind: "issue",
        temporalField: "updated",
        repository,
        maximum: 10,
      });
    } catch (error) {
      if (isRateLimit(error)) {
        expect(api.rateLimitEvents()).toBeGreaterThan(0);
        return;
      }
      throw error;
    }
    expect(issueSearch.total_count).toBeGreaterThanOrEqual(0);
    for (const issue of issueSearch.items.slice(0, 3)) {
      const comments = await api.listIssueComments(repository, issue.number, 10);
      expect(comments.length).toBeLessThanOrEqual(10);
      if (comments.length > 0) {
        expect(comments[0]?.html_url).toContain("github.com/");
        break;
      }
    }

    const prSearch = await api.searchIssues({
      query,
      kind: "pr",
      temporalField: "updated",
      repository,
      maximum: 10,
    });
    expect(prSearch.items.every((item) => item.pull_request !== undefined)).toBe(true);
    for (const pr of prSearch.items.slice(0, 3)) {
      const reviewComments = await api.listReviewComments(repository, pr.number, 10);
      expect(reviewComments.length).toBeLessThanOrEqual(10);
      if (reviewComments.length > 0) {
        expect(reviewComments[0]?.html_url).toContain("github.com/");
        break;
      }
    }
  }, 60_000);

  it("reads bounded published release metadata without downloading assets", async () => {
    const observedUrls: string[] = [];
    const fetchImplementation: typeof fetch = (input, init) => {
      const url = typeof input === "string" || input instanceof URL ? input.toString() : input.url;
      observedUrls.push(url);
      return fetch(input, init);
    };
    const api = new GitHubApiClient(configuration().github, { fetchImplementation });
    const releases = await api.listReleases(repository, 3);
    expect(releases.length).toBeLessThanOrEqual(3);
    expect(releases.every((release) => !release.draft)).toBe(true);
    expect(observedUrls).toHaveLength(1);
    expect(observedUrls[0]).toContain(`/repos/${repository}/releases`);
    expect(observedUrls.some((url) => /\/releases\/assets\/|\/download\//u.test(url))).toBe(false);
  });

  it("runs the complete mission → developer plan → public GitHub → signals path with zero paid usage", async () => {
    const request = baseRequest({
      requestId: "req_c1j3_live_github",
      description: `Research current implementation difficulty, bug pain, feature demand, migration discussion, and integration problems around ${repository} using public GitHub evidence only.`,
      subject: {
        type: "technology",
        name: repository,
        description: `${repository} public developer project`,
      },
      temporal: { intent: "current", maxAgeDays: 90 },
      exclusions: [
        "private repositories",
        "developer identity enrichment",
        "contact enrichment",
        "outreach",
      ],
    });
    const fixture = await runDiscovery(request, createTestContext());
    const result = await runSelectedDeveloperSourceAdapters({
      request,
      searchResults: fixture.artifact,
      sourceConfiguration: configuration(),
    });
    const validated = validateDeveloperArtifactSet({
      plan: result.plan,
      repositoryCollection: result.repositoryCollection,
      threadManifest: result.threadManifest,
      threadMetadata: result.threadMetadata,
      threads: result.threads,
      commentManifest: result.commentManifest,
      commentMetadata: result.commentMetadata,
      commentCollections: result.commentCollections,
      signals: result.signals,
      telemetry: result.telemetry,
    });
    expect(validated.repositoryCollection.repositories.length).toBeGreaterThan(0);
    expect(validated.telemetry.totals.paidRequests).toBe(0);
    expect(validated.telemetry.totals.paidCredits).toBe(0);
    expect(JSON.stringify(validated)).not.toMatch(
      /authorization|accessToken|refreshToken|commitEmail|emailAddress/iu,
    );
    console.info(
      `C1J3_GITHUB_LIVE=${JSON.stringify({
        accessMode: validated.telemetry.accessMode,
        repositorySearchRequests: validated.telemetry.totals.repositorySearchRequests,
        issueSearchRequests: validated.telemetry.totals.issueSearchRequests,
        repositoryMetadataRequests: validated.telemetry.totals.repositoryMetadataRequests,
        issueDetailRequests: validated.telemetry.totals.issueDetailRequests,
        pullRequestDetailRequests: validated.telemetry.totals.pullRequestDetailRequests,
        issueCommentRequests: validated.telemetry.totals.issueCommentRequests,
        pullReviewCommentRequests: validated.telemetry.totals.pullReviewCommentRequests,
        releaseRequests: validated.telemetry.totals.releaseRequests,
        repositories: validated.telemetry.totals.repositoriesAccepted,
        threads: validated.telemetry.totals.threadsAccepted,
        comments: validated.telemetry.totals.commentsAccepted,
        releases: validated.telemetry.totals.releasesAccepted,
        signals: validated.telemetry.totals.signalsGenerated,
        rateLimitEvents: validated.telemetry.totals.rateLimitEvents,
        privateResourcesRejected: validated.telemetry.totals.privateResourcesRejected,
        paidRequests: validated.telemetry.totals.paidRequests,
        paidCredits: validated.telemetry.totals.paidCredits,
      })}`,
    );
  }, 90_000);
});
