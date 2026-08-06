/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/require-await */
import { describe, expect, it } from "vitest";
import { parseExtractionConfiguration } from "../../src/extraction/index.js";
import { runDiscovery } from "../../src/runner/index.js";
import {
  parseSourceAdapterConfiguration,
  runSelectedHiringSourceAdapters,
  validateHiringArtifactSet,
  type HiringProviderAdapter,
} from "../../src/source-adapters/index.js";
import type { StructuredContentArtifactV1 } from "../../src/extraction/structured/contracts/structured-content-v1.js";
import { baseRequest, createTestContext } from "../helpers.js";

async function validSet() {
  const fixture = await runDiscovery(baseRequest(), createTestContext());
  const template = fixture.artifact.results[0]!;
  const searchResults = {
    ...fixture.artifact,
    requestId: "request_validation",
    results: [
      {
        ...template,
        id: "result_acme",
        title: "Acme",
        url: "https://acme.example/careers",
        normalizedUrl: "https://acme.example/careers",
        domain: "acme.example",
        authorOrCompany: "Acme",
        credibility: "official" as const,
      },
    ],
  };
  const structuredContent = {
    artifactId: "structured_validation",
    items: [
      {
        structuredContentItemId: "structured_item_validation",
        requestedUrl: "https://acme.example/careers",
        canonicalUrl: "https://acme.example/careers",
        sourceMetadata: { organizationName: "Acme" },
        sections: [],
        links: [
          {
            linkId: "board_link",
            text: "Jobs",
            url: "https://boards.greenhouse.io/acme",
            internal: false,
            safe: true,
          },
        ],
      },
    ],
  } as unknown as StructuredContentArtifactV1;
  const adapter: HiringProviderAdapter = {
    id: "greenhouse_public_jobs",
    retrieve: async ({ board }) => ({
      providerId: "greenhouse_public_jobs",
      board,
      rawJobs: [
        {
          sourceProviderId: "greenhouse_public_jobs",
          sourceNativeId: "job-1",
          title: "Director of Data",
          descriptionText: "Python and Snowflake leadership.",
          department: "Data",
          workplaceType: "remote",
          locations: [{ rawText: "Remote", remote: true }],
          publishedAt: "2026-08-01T00:00:00.000Z",
          jobUrl: "https://boards.greenhouse.io/acme/jobs/1",
          applicationUrl: "https://boards.greenhouse.io/acme/jobs/1",
          limitations: [],
        },
      ],
      requests: 1,
      pages: 1,
      durationMs: 5,
      outcome: "success",
      warnings: [],
    }),
  };
  const sourceConfiguration = parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "hiring",
  });
  const result = await runSelectedHiringSourceAdapters({
    request: baseRequest({
      requestId: "request_validation",
      subject: { type: "company", name: "Acme", description: "Acme company" },
      description: "AI data platform",
    }),
    searchResults,
    structuredContent,
    sourceConfiguration,
    extractionConfiguration: parseExtractionConfiguration({}),
    providerPolicy: "free_only",
    dependencies: { adapters: [adapter], now: () => new Date("2026-08-06T00:00:00.000Z") },
  });
  return { ...result, searchResults, structuredContent };
}

describe("strict hiring artifact validation", () => {
  it("accepts a complete deterministic artifact set", async () => {
    const set = await validSet();
    expect(
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: set.jobCollection,
        hiringSignals: set.hiringSignals,
        telemetry: set.telemetry,
        providerPolicy: "free_only",
      }).jobCollection.jobs,
    ).toHaveLength(1);
  });

  it("rejects private URLs, candidate data, and raw HTML recursively", async () => {
    const set = await validSet();
    const privateCollection = structuredClone(set.jobCollection);
    privateCollection.boards[0]!.publicBoardUrl = "http://127.0.0.1/jobs";
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: privateCollection,
        hiringSignals: set.hiringSignals,
        telemetry: set.telemetry,
      }),
    ).toThrow(/private or local URL/u);

    const candidateCollection = structuredClone(set.jobCollection) as unknown as Record<
      string,
      unknown
    >;
    candidateCollection["candidateEmail"] = "person@example.com";
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: candidateCollection,
        hiringSignals: set.hiringSignals,
        telemetry: set.telemetry,
      }),
    ).toThrow(/HIRING_PRIVATE_DATA_REJECTED/u);

    const rawHtmlSignals = structuredClone(set.hiringSignals) as unknown as Record<string, unknown>;
    rawHtmlSignals["rawHtml"] = "<script>bad()</script>";
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: set.jobCollection,
        hiringSignals: rawHtmlSignals,
        telemetry: set.telemetry,
      }),
    ).toThrow(/HIRING_PRIVATE_DATA_REJECTED/u);
  });

  it("rejects orphan boards, jobs, signals, digest mismatches, and impossible totals", async () => {
    const set = await validSet();
    const orphanJob = structuredClone(set.jobCollection);
    orphanJob.jobs[0]!.boardId = "missing_board";
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: orphanJob,
        hiringSignals: set.hiringSignals,
        telemetry: set.telemetry,
      }),
    ).toThrow(/HIRING_ORPHAN_REFERENCE/u);

    const orphanSignal = structuredClone(set.hiringSignals);
    orphanSignal.signals[0]!.supportingJobIds = ["missing_job"];
    orphanSignal.signals[0]!.evidenceCount = 1;
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: set.jobCollection,
        hiringSignals: orphanSignal,
        telemetry: set.telemetry,
      }),
    ).toThrow(/HIRING_SIGNAL_REFERENCE_INVALID/u);

    const badDigest = structuredClone(set.jobCollection);
    badDigest.sourceTargetPlanDigest = "b".repeat(64);
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: badDigest,
        hiringSignals: set.hiringSignals,
        telemetry: set.telemetry,
      }),
    ).toThrow(/JOB_COLLECTION_MISMATCH/u);

    const impossibleTelemetry = structuredClone(set.telemetry);
    impossibleTelemetry.totals.paidRequests = 1;
    expect(() =>
      validateHiringArtifactSet({
        searchResults: set.searchResults,
        structuredContent: set.structuredContent,
        sourceTargetPlan: set.sourceTargetPlan,
        jobCollection: set.jobCollection,
        hiringSignals: set.hiringSignals,
        telemetry: impossibleTelemetry,
        providerPolicy: "free_only",
      }),
    ).toThrow(/paid requests are forbidden/u);
  });
});
