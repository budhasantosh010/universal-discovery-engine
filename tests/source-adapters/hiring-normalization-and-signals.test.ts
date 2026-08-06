/* eslint-disable @typescript-eslint/no-non-null-assertion */
/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it } from "vitest";
import { parseExtractionConfiguration } from "../../src/extraction/index.js";
import { ProviderHttpClient } from "../../src/http/index.js";
import { runDiscovery } from "../../src/runner/index.js";
import {
  GenericCareersPageAdapter,
  JobPostingJsonLdAdapter,
  JobCollectionArtifactV1Schema,
  analyzeHiringSignals,
  deduplicateJobs,
  deterministicJobCollectionId,
  extractTechnologyMentions,
  normalizeHiringJob,
  parseSourceAdapterConfiguration,
  runSelectedHiringSourceAdapters,
  classifyRoleFamily,
  classifySeniority,
  type HiringProviderAdapter,
  type JobBoardSourceV1,
  type RawHiringJob,
  type SourceTargetPlanArtifactV1,
} from "../../src/source-adapters/index.js";
import type { ExtractedContentArtifactV1 } from "../../src/extraction/contracts/extracted-content-v1.js";
import type { StructuredContentArtifactV1 } from "../../src/extraction/structured/contracts/structured-content-v1.js";
import { baseRequest, createTestContext } from "../helpers.js";

function sourceConfiguration() {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "hiring",
    DISCOVERY_HIRING_MAX_TARGETS: "5",
    DISCOVERY_HIRING_MAX_BOARDS_PER_TARGET: "3",
    DISCOVERY_HIRING_MAX_JOBS_PER_BOARD: "50",
    DISCOVERY_HIRING_MAX_TOTAL_JOBS: "100",
  });
}

function board(
  providerId: JobBoardSourceV1["providerId"] = "greenhouse_public_jobs",
  boardId = "board_acme",
): JobBoardSourceV1 {
  return {
    boardId,
    targetId: "target_acme",
    providerId,
    accessCategory:
      providerId === "smartrecruiters_posting_api" ? "authenticated_free" : "keyless_free",
    boardSlug: "acme",
    publicBoardUrl:
      providerId === "generic_careers_page"
        ? "https://acme.example/careers"
        : providerId === "jobposting_jsonld"
          ? "https://acme.example/jobs/data"
          : "https://boards.greenhouse.io/acme",
    companyNameHint: "Acme",
    companyDomainHint: "acme.example",
    relationshipConfidence: 0.95,
    relationshipEvidence: [
      {
        type: "linked_from_official_site",
        description: "Official site link.",
        confidence: 0.95,
      },
    ],
    status: "validated",
    limitations: [],
  };
}

function rawJob(overrides: Partial<RawHiringJob> = {}): RawHiringJob {
  return {
    sourceProviderId: "greenhouse_public_jobs",
    sourceNativeId: "job-1",
    title: "Senior Data Engineer",
    descriptionText: "Build Python data pipelines on AWS and Snowflake using SQL.",
    department: "Data",
    employmentType: "Full-time",
    workplaceType: "remote",
    locations: [{ rawText: "Remote - US", remote: true }],
    publishedAt: "2026-08-01T00:00:00.000Z",
    jobUrl: "https://boards.greenhouse.io/acme/jobs/1",
    applicationUrl: "https://boards.greenhouse.io/acme/jobs/1",
    limitations: [],
    ...overrides,
  };
}

function normalized(overrides: Partial<RawHiringJob> = {}, selectedBoard = board()) {
  const result = normalizeHiringJob({
    requestId: "request_acme",
    board: selectedBoard,
    raw: rawJob(overrides),
    configuration: sourceConfiguration(),
    remainingDescriptionCharacters: 1_000_000,
  });
  if (result.job === undefined) throw new Error(result.failureCode);
  return result.job;
}

describe("deterministic job classification and normalization", () => {
  it.each([
    ["Staff Software Engineer", "Engineering", "engineering"],
    ["Machine Learning Engineer", "Data", "data_ai"],
    ["Director of Information Security", "Security", "it_security"],
    ["Account Executive", "Sales", "sales"],
    ["Customer Success Manager", "Customer Success", "customer_success"],
    ["Product Designer", "Design", "design"],
  ])("classifies %s", (title, department, family) => {
    expect(classifyRoleFamily({ title, department }).family).toBe(family);
  });

  it.each([
    ["Chief Technology Officer", "c_suite"],
    ["VP Sales", "vice_president"],
    ["Director of Data", "director"],
    ["Engineering Manager", "manager"],
    ["Principal Engineer", "staff_principal"],
    ["Senior Engineer", "senior"],
    ["Software Intern", "intern"],
    ["Junior Analyst", "entry"],
    ["Technical Lead", "unknown"],
  ])("classifies seniority for %s", (title, level) => {
    expect(classifySeniority(title).level).toBe(level);
  });

  it("extracts explicit technologies with aliases and avoids ambiguous Go", () => {
    const mentions = extractTechnologyMentions({
      title: "Cloud Engineer",
      description:
        "AWS, Kubernetes, Docker, Python, GCP, and React are required. Go to work daily.",
      requirements: "Golang experience is helpful.",
    });
    expect(mentions.map((item) => item.canonicalName)).toEqual(
      expect.arrayContaining([
        "AWS",
        "Kubernetes",
        "Docker",
        "Python",
        "Google Cloud",
        "React",
        "Go",
      ]),
    );
    expect(
      extractTechnologyMentions({ title: "Manager", description: "Go to market planning." }).some(
        (item) => item.canonicalName === "Go",
      ),
    ).toBe(false);
  });

  it("normalizes bounded descriptions, locations, hashes, provenance, skills, and technology", () => {
    const job = normalized();
    expect(job.roleFamily).toBe("data_ai");
    expect(job.seniority).toBe("senior");
    expect(job.workplaceType).toBe("remote");
    expect(job.locations[0]).toMatchObject({ rawText: "Remote - US", remote: true });
    expect(job.descriptionHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(job.contentHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(job.technologyMentions.map((item) => item.canonicalName)).toEqual(
      expect.arrayContaining(["Python", "AWS", "Snowflake"]),
    );
    expect(job.skillMentions.map((item) => item.canonicalName)).toContain("SQL");
    expect(job.provenance).toHaveLength(1);
  });
});

describe("job deduplication", () => {
  it("merges native/URL duplicates and preserves combined provenance", () => {
    const api = normalized();
    const jsonLdBoard = board("jobposting_jsonld", "board_jsonld");
    const jsonLd = normalized(
      {
        sourceProviderId: "jobposting_jsonld",
        sourceNativeId: "jsonld-1",
        jobUrl: api.jobUrl,
        applicationUrl: undefined,
        descriptionText: `${api.descriptionText ?? ""} More detailed public text.`,
      },
      jsonLdBoard,
    );
    const result = deduplicateJobs([api, jsonLd]);
    expect(result.jobs).toHaveLength(1);
    expect(result.duplicatesRemoved).toBe(1);
    expect(result.jobs[0]?.provenance).toHaveLength(2);
    expect(result.jobs[0]?.descriptionText?.length).toBeGreaterThan(
      api.descriptionText?.length ?? 0,
    );
  });

  it("retains same-title jobs in different locations or departments", () => {
    const first = normalized();
    const second = normalized({
      sourceNativeId: "job-2",
      jobUrl: "https://boards.greenhouse.io/acme/jobs/2",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/2",
      locations: [{ rawText: "London" }],
    });
    const third = normalized({
      sourceNativeId: "job-3",
      jobUrl: "https://boards.greenhouse.io/acme/jobs/3",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/3",
      department: "Platform",
    });
    expect(deduplicateJobs([first, second, third]).jobs).toHaveLength(3);
  });
});

describe("JSON-LD and generic careers fallbacks", () => {
  const client = new ProviderHttpClient({
    timeoutMs: 1_000,
    maxAttempts: 1,
    concurrency: 1,
    fetchImplementation: async () => {
      throw new Error("No network request expected");
    },
  });

  it("accepts current matching JobPosting data and rejects expired or wrong-company entries", async () => {
    const extracted = {
      items: [
        {
          extractionItemId: "extraction_1",
          requestedUrl: "https://acme.example/jobs/data",
          canonicalUrl: "https://acme.example/jobs/data",
          structuredData: [
            {
              types: ["JobPosting"],
              id: "current",
              headline: "Data Scientist",
              description: "Python and OpenAI.",
              hiringOrganizationName: "Acme",
              employmentType: ["FullTime"],
              jobLocationText: ["Remote"],
              datePublished: "2026-08-01T00:00:00.000Z",
              validThrough: "2027-08-01T00:00:00.000Z",
              url: "https://acme.example/jobs/data",
              sourceBlockIndex: 0,
              confidence: 0.9,
              limitations: [],
            },
            {
              types: ["JobPosting"],
              id: "expired",
              headline: "Old Role",
              hiringOrganizationName: "Acme",
              validThrough: "2020-01-01T00:00:00.000Z",
              url: "https://acme.example/jobs/old",
              sourceBlockIndex: 1,
              confidence: 0.9,
              limitations: [],
            },
            {
              types: ["JobPosting"],
              id: "wrong",
              headline: "Wrong Company",
              hiringOrganizationName: "Other Corp",
              url: "https://acme.example/jobs/wrong",
              sourceBlockIndex: 2,
              confidence: 0.9,
              limitations: [],
            },
          ],
        },
      ],
    } as unknown as ExtractedContentArtifactV1;
    const result = await new JobPostingJsonLdAdapter().retrieve({
      board: board("jobposting_jsonld", "board_jsonld"),
      configuration: sourceConfiguration(),
      client,
      extractedContent: extracted,
      now: () => new Date("2026-08-06T00:00:00.000Z"),
    });
    expect(result.rawJobs).toHaveLength(1);
    expect(result.rawJobs[0]?.title).toBe("Data Scientist");
    expect(result.outcome).toBe("partial");
  });

  it("requires at least two generic careers signals and rejects navigation/blog links", async () => {
    const structured = {
      items: [
        {
          requestedUrl: "https://acme.example/careers",
          canonicalUrl: "https://acme.example/careers",
          sections: [
            {
              sectionId: "section_jobs",
              sequence: 0,
              heading: "Open positions",
              text: "Senior Security Engineer\nRemote - US\nApply now",
            },
          ],
          links: [
            {
              linkId: "job_link",
              text: "Senior Security Engineer",
              url: "https://acme.example/jobs/security-engineer",
              internal: true,
              sourceSectionId: "section_jobs",
              safe: true,
            },
            {
              linkId: "blog_link",
              text: "Engineering blog",
              url: "https://acme.example/blog/security",
              internal: true,
              sourceSectionId: "section_jobs",
              safe: true,
            },
          ],
        },
      ],
    } as unknown as StructuredContentArtifactV1;
    const result = await new GenericCareersPageAdapter().retrieve({
      board: board("generic_careers_page", "board_generic"),
      configuration: sourceConfiguration(),
      client,
      structuredContent: structured,
    });
    expect(result.rawJobs).toHaveLength(1);
    expect(result.rawJobs[0]?.title).toBe("Senior Security Engineer");
    expect(result.rawJobs[0]?.workplaceType).toBe("remote");
  });
});

describe("hiring signals and complete source runner", () => {
  it("generates deterministic bounded signals without budget or purchase-intent claims", () => {
    const jobs = [
      normalized({ sourceNativeId: "1", jobUrl: "https://boards.greenhouse.io/acme/jobs/1" }),
      normalized({
        sourceNativeId: "2",
        jobUrl: "https://boards.greenhouse.io/acme/jobs/2",
        title: "Director of Data Science",
      }),
      normalized({
        sourceNativeId: "3",
        jobUrl: "https://boards.greenhouse.io/acme/jobs/3",
        title: "Machine Learning Engineer",
        locations: [{ rawText: "London" }],
      }),
    ];
    const sourcePlan = {
      artifactId: "plan_1",
      requestId: "request_acme",
    } as SourceTargetPlanArtifactV1;
    const withoutId = {
      schemaVersion: "1.0" as const,
      artifactKind: "job_collection.v1" as const,
      requestId: "request_acme",
      sourceTargetPlanArtifactId: sourcePlan.artifactId,
      sourceTargetPlanDigest: "a".repeat(64),
      boards: [board()],
      jobs,
      summary: {
        targetsAttempted: 1,
        boardsValidated: 1,
        boardsFailed: 0,
        rawJobsReceived: 3,
        acceptedJobs: 3,
        duplicateJobsRemoved: 0,
        invalidJobsRemoved: 0,
        activeJobs: 3,
        undatedJobs: 0,
        providersUsed: ["greenhouse_public_jobs" as const],
        companiesRepresented: 1,
        departments: ["Data"],
        locations: ["London", "Remote - US"],
        workplaceTypes: ["remote" as const],
      },
      limitations: [],
      warnings: [],
    };
    const collection = JobCollectionArtifactV1Schema.parse({
      ...withoutId,
      artifactId: deterministicJobCollectionId(withoutId),
    });
    const signals = analyzeHiringSignals({
      request: baseRequest({
        requestId: "request_acme",
        description: "AI data platform for Snowflake teams",
      }),
      jobCollection: collection,
      observedAt: "2026-08-06T00:00:00.000Z",
    });
    expect(signals.signals.map((signal) => signal.type)).toEqual(
      expect.arrayContaining([
        "leadership_hiring",
        "department_hiring_concentration",
        "data_ai_investment_possible",
        "technology_demand",
        "geographic_hiring_spread",
      ]),
    );
    expect(signals.signals.some((signal) => signal.missionRelevance?.relevant)).toBe(true);
    expect(
      signals.signals.every((signal) => signal.confidence >= 0 && signal.confidence <= 1),
    ).toBe(true);
    expect(signals.signals.map((signal) => signal.inference).join(" ")).not.toMatch(
      /confirmed budget|ready to buy|proves they are expanding|replacement hire/iu,
    );
  });

  it("runs target planning through validated official ATS evidence, normalization, signals, and telemetry", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const template = fixture.artifact.results[0]!;
    const searchResults = {
      ...fixture.artifact,
      requestId: "request_acme",
      results: [
        {
          ...template,
          id: "official_acme",
          title: "Acme",
          url: "https://acme.example/careers",
          normalizedUrl: "https://acme.example/careers",
          domain: "acme.example",
          authorOrCompany: "Acme",
          credibility: "official" as const,
        },
      ],
    };
    const structured = {
      artifactId: "structured_acme",
      items: [
        {
          structuredContentItemId: "structured_item_acme",
          requestedUrl: "https://acme.example/careers",
          canonicalUrl: "https://acme.example/careers",
          sourceMetadata: { organizationName: "Acme" },
          sections: [],
          links: [
            {
              linkId: "greenhouse",
              text: "Open jobs",
              url: "https://boards.greenhouse.io/acme",
              internal: false,
              safe: true,
            },
          ],
        },
      ],
    } as unknown as StructuredContentArtifactV1;
    const fake: HiringProviderAdapter = {
      id: "greenhouse_public_jobs",
      retrieve: async ({ board: selectedBoard }) => ({
        providerId: "greenhouse_public_jobs",
        board: selectedBoard,
        rawJobs: [
          rawJob({
            sourceNativeId: "a",
            title: "Director of Data Science",
            jobUrl: "https://boards.greenhouse.io/acme/jobs/a",
            applicationUrl: "https://boards.greenhouse.io/acme/jobs/a",
          }),
          rawJob({
            sourceNativeId: "b",
            title: "Machine Learning Engineer",
            jobUrl: "https://boards.greenhouse.io/acme/jobs/b",
            applicationUrl: "https://boards.greenhouse.io/acme/jobs/b",
          }),
          rawJob({
            sourceNativeId: "c",
            title: "Data Engineer",
            jobUrl: "https://boards.greenhouse.io/acme/jobs/c",
            applicationUrl: "https://boards.greenhouse.io/acme/jobs/c",
            locations: [{ rawText: "London" }],
          }),
        ],
        requests: 1,
        pages: 1,
        durationMs: 10,
        outcome: "success",
        warnings: [],
      }),
    };
    const result = await runSelectedHiringSourceAdapters({
      request: baseRequest({
        requestId: "request_acme",
        subject: { type: "company", name: "Acme", description: "Acme company" },
        description: "AI data platform",
      }),
      searchResults,
      structuredContent: structured,
      sourceConfiguration: sourceConfiguration(),
      extractionConfiguration: parseExtractionConfiguration({}),
      providerPolicy: "free_only",
      dependencies: {
        adapters: [fake],
        now: () => new Date("2026-08-06T00:00:00.000Z"),
      },
    });
    expect(result.sourceTargetPlan.summary.targetsSelected).toBe(1);
    expect(result.jobCollection.summary.acceptedJobs).toBe(3);
    expect(result.hiringSignals.summary.signalsGenerated).toBeGreaterThan(0);
    expect(result.telemetry.totals.keylessRequests).toBe(1);
    expect(result.telemetry.totals.paidRequests).toBe(0);
  });
});
