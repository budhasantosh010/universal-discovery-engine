/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it } from "vitest";
import {
  discoverHiringBoards,
  parseSourceAdapterConfiguration,
  SourceTargetPlanArtifactV1Schema,
  deterministicSourceTargetPlanId,
  type SourceTargetPlanArtifactV1,
} from "../../src/source-adapters/index.js";
import type { PublicResourceFetchResult } from "../../src/extraction/fetch/public-http-fetcher.js";

function configuration(overrides: Record<string, string> = {}) {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "hiring",
    DISCOVERY_HIRING_MAX_CONVENTIONAL_PATH_PROBES: "2",
    DISCOVERY_HIRING_MAX_DISCOVERY_QUERIES_PER_TARGET: "2",
    ...overrides,
  });
}

function plan(overrides: Partial<SourceTargetPlanArtifactV1["targets"][number]> = {}) {
  const withoutId: Omit<SourceTargetPlanArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "source_target_plan.v1",
    requestId: "request_discovery",
    sourceFamily: "hiring",
    searchResultsDigest: "a".repeat(64),
    policy: {
      maximumTargets: 10,
      minimumTargetConfidence: 0.6,
      maximumBoardsPerTarget: 3,
      maximumDiscoveryQueriesPerTarget: 2,
    },
    targets: [
      {
        targetId: "target_acme",
        companyNameHint: "Acme",
        companyDomainHint: "acme.example",
        officialWebsiteUrlHint: "https://acme.example",
        evidenceReferences: [],
        confidence: 0.9,
        selectionReasons: ["Official domain known."],
        candidateCareersUrls: [],
        candidateBoardUrls: [],
        status: "selected",
        limitations: [],
        ...overrides,
      },
    ],
    summary: {
      candidatesEvaluated: 1,
      targetsSelected: overrides.status === "skipped" ? 0 : 1,
      targetsSkipped: overrides.status === "skipped" ? 1 : 0,
      targetsManualRequired: overrides.status === "manual_required" ? 1 : 0,
    },
    warnings: [],
  };
  return SourceTargetPlanArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicSourceTargetPlanId(withoutId),
  });
}

function fetched(input: {
  requestedUrl: string;
  finalUrl?: string;
  html?: string;
}): PublicResourceFetchResult {
  const body = new TextEncoder().encode(input.html ?? "<html><body>Careers</body></html>");
  return {
    requestedUrl: input.requestedUrl,
    finalUrl: input.finalUrl ?? input.requestedUrl,
    statusCode: 200,
    contentType: "text/html",
    downloadedBytes: body.byteLength,
    redirectCount: input.finalUrl === undefined ? 0 : 1,
    attempts: 1,
    durationMs: 5,
    fetchedAt: "2026-08-06T00:00:00.000Z",
    body,
    robotsDecision: "allowed",
    warnings: [],
  };
}

describe("bounded careers-source discovery", () => {
  it("follows a bounded conventional careers redirect to a validated ATS board", async () => {
    const requested: string[] = [];
    const result = await discoverHiringBoards({
      sourceTargetPlan: plan(),
      configuration: configuration(),
      dependencies: {
        fetchPage: async (url) => {
          requested.push(url);
          if (url.endsWith("/careers")) {
            return fetched({
              requestedUrl: url,
              finalUrl: "https://boards.greenhouse.io/acme",
            });
          }
          throw new Error("CAREERS_PAGE_NOT_FOUND");
        },
      },
    });
    expect(requested).toEqual(["https://acme.example/careers", "https://acme.example/jobs"]);
    expect(result.boards[0]).toMatchObject({
      providerId: "greenhouse_public_jobs",
      boardSlug: "acme",
      status: "validated",
    });
    expect(result.probesAttempted).toBe(2);
  });

  it("detects an ATS link embedded on the official careers page", async () => {
    const result = await discoverHiringBoards({
      sourceTargetPlan: plan(),
      configuration: configuration({ DISCOVERY_HIRING_MAX_CONVENTIONAL_PATH_PROBES: "1" }),
      dependencies: {
        fetchPage: async (url) =>
          fetched({
            requestedUrl: url,
            html: '<html><body><a href="https://jobs.ashbyhq.com/acme">Open roles</a></body></html>',
          }),
      },
    });
    expect(result.boards[0]).toMatchObject({
      providerId: "ashby_public_jobs",
      boardSlug: "acme",
      status: "validated",
    });
  });

  it("uses at most two free-search queries only after unresolved official probes", async () => {
    const queriesObserved: string[][] = [];
    const result = await discoverHiringBoards({
      sourceTargetPlan: plan(),
      configuration: configuration(),
      dependencies: {
        fetchPage: async () => {
          throw new Error("CAREERS_PAGE_NOT_FOUND");
        },
        search: async (_target, queries) => {
          queriesObserved.push(queries);
          return [
            {
              url: "https://jobs.lever.co/acme",
              companyNameObserved: "Acme",
            },
          ];
        },
      },
    });
    expect(queriesObserved).toHaveLength(1);
    expect(queriesObserved[0]).toHaveLength(2);
    expect(result.searchQueriesAttempted).toBe(2);
    expect(result.boards[0]).toMatchObject({
      providerId: "lever_public_jobs",
      status: "validated",
    });
  });

  it("never guesses without an official domain and reports no validated board", async () => {
    const result = await discoverHiringBoards({
      sourceTargetPlan: plan({
        companyDomainHint: undefined,
        officialWebsiteUrlHint: undefined,
        candidateBoardUrls: [],
        candidateCareersUrls: [],
      }),
      configuration: configuration(),
      dependencies: {
        fetchPage: async () => {
          throw new Error("unexpected fetch");
        },
      },
    });
    expect(result.probesAttempted).toBe(0);
    expect(result.boards).toHaveLength(0);
    expect(result.warnings.join(" ")).toContain("ATS_BOARD_NOT_DETECTED");
  });

  it("preserves timeout, challenge, robots, and cancellation failures as warnings", async () => {
    const controller = new AbortController();
    controller.abort();
    const errors = [
      "CAREERS_PAGE_ROBOTS_DISALLOWED",
      "CAREERS_PAGE_CHALLENGE_DETECTED",
      "GREENHOUSE_TIMEOUT",
      "AbortError",
    ];
    let index = 0;
    const result = await discoverHiringBoards({
      sourceTargetPlan: plan(),
      configuration: configuration(),
      dependencies: {
        fetchPage: async () => {
          throw new Error(errors[index++] ?? "CAREERS_PAGE_NOT_FOUND");
        },
      },
      signal: controller.signal,
    });
    expect(result.boards).toHaveLength(0);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings.join(" ")).toMatch(
      /CAREERS_PAGE_ROBOTS_DISALLOWED|CAREERS_PAGE_CHALLENGE_DETECTED/u,
    );
  });
});
