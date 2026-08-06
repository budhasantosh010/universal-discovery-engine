/* eslint-disable @typescript-eslint/no-base-to-string, @typescript-eslint/no-unnecessary-type-conversion, @typescript-eslint/require-await */
import { describe, expect, it } from "vitest";
import { ProviderHttpClient } from "../../src/http/index.js";
import {
  AshbyPublicJobsAdapter,
  GreenhousePublicJobsAdapter,
  LeverPublicJobsAdapter,
  SmartRecruitersPostingApiAdapter,
  WorkablePublicJobsAdapter,
  parseSourceAdapterConfiguration,
  type HiringProviderIdV1,
  type JobBoardSourceV1,
} from "../../src/source-adapters/index.js";

function configuration(overrides: Record<string, string> = {}) {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "hiring",
    DISCOVERY_HIRING_MAX_JOBS_PER_BOARD: "10",
    DISCOVERY_HIRING_MAX_TOTAL_JOBS: "50",
    ...overrides,
  });
}

function board(
  providerId: HiringProviderIdV1,
  boardSlug: string,
  url: string,
  region?: string,
): JobBoardSourceV1 {
  return {
    boardId: `board_${providerId}`,
    targetId: "target_acme",
    providerId,
    accessCategory:
      providerId === "smartrecruiters_posting_api" ? "authenticated_free" : "keyless_free",
    boardSlug,
    ...(region === undefined ? {} : { providerRegion: region }),
    publicBoardUrl: url,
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

function jsonClient(
  handler: (url: URL, init: RequestInit | undefined) => unknown,
): ProviderHttpClient {
  return new ProviderHttpClient({
    timeoutMs: 5_000,
    maxAttempts: 1,
    concurrency: 2,
    fetchImplementation: async (input, init) => {
      const url = new URL(String(input));
      const body = handler(url, init);
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
}

describe("Greenhouse public jobs", () => {
  it("uses content=true, normalizes departments/offices, sanitizes descriptions, and never applies", async () => {
    const requests: Array<{ url: string; method: string }> = [];
    const client = jsonClient((url, init) => {
      requests.push({ url: url.toString(), method: String(init?.method ?? "GET") });
      return {
        jobs: [
          {
            id: 42,
            internal_job_id: 99,
            title: "Senior Platform Engineer",
            updated_at: "2026-08-01T12:00:00Z",
            location: { name: "Remote - US" },
            absolute_url: "https://boards.greenhouse.io/acme/jobs/42",
            language: "en",
            departments: [{ name: "Engineering" }],
            offices: [{ name: "New York", location: "New York, NY" }],
            content: "<p>Build AWS systems.</p><script>applyToJob()</script>",
          },
        ],
      };
    });
    const result = await new GreenhousePublicJobsAdapter().retrieve({
      board: board("greenhouse_public_jobs", "acme", "https://boards.greenhouse.io/acme"),
      configuration: configuration(),
      client,
    });
    expect(requests).toEqual([
      {
        url: "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true",
        method: "GET",
      },
    ]);
    expect(result.rawJobs[0]).toMatchObject({
      sourceNativeId: "42",
      department: "Engineering",
      workplaceType: "remote",
    });
    expect(result.rawJobs[0]?.descriptionText).toContain("Build AWS systems");
    expect(result.rawJobs[0]?.descriptionText).not.toContain("applyToJob");
  });
});

describe("Ashby public jobs", () => {
  it("retains only listed jobs and optionally preserves source compensation", async () => {
    const requests: string[] = [];
    const client = jsonClient((url) => {
      requests.push(url.toString());
      return {
        apiVersion: "1",
        jobs: [
          {
            id: "listed",
            title: "Data Scientist",
            location: "Remote",
            secondaryLocations: [{ location: "London" }],
            department: "Data",
            team: "AI",
            isListed: true,
            isRemote: true,
            workplaceType: "Remote",
            descriptionHtml: "<p>Python and Databricks.</p>",
            publishedAt: "2026-08-01T00:00:00Z",
            employmentType: "FullTime",
            jobUrl: "https://jobs.ashbyhq.com/acme/listed",
            applyUrl: "https://jobs.ashbyhq.com/acme/listed/application",
            compensation: { compensationTierSummary: "$150k-$190k" },
          },
          {
            id: "hidden",
            title: "Hidden job",
            isListed: false,
            jobUrl: "https://jobs.ashbyhq.com/acme/hidden",
          },
        ],
      };
    });
    const result = await new AshbyPublicJobsAdapter().retrieve({
      board: board("ashby_public_jobs", "acme", "https://jobs.ashbyhq.com/acme"),
      configuration: configuration(),
      client,
    });
    expect(requests[0]).toContain("includeCompensation=true");
    expect(result.rawJobs).toHaveLength(1);
    expect(result.rawJobs[0]).toMatchObject({
      sourceNativeId: "listed",
      workplaceType: "remote",
      department: "Data",
      team: "AI",
    });
    expect(result.rawJobs[0]?.compensation?.rawText).toBe("$150k-$190k");
    expect(result.warnings.join(" ")).toMatch(/unlisted/u);
  });
});

describe("Lever public jobs", () => {
  it("uses the EU public GET endpoint, paginates safely, and never sends an application POST", async () => {
    const requests: Array<{ url: string; method: string }> = [];
    const client = jsonClient((url, init) => {
      requests.push({ url: url.toString(), method: String(init?.method ?? "GET") });
      const skip = Number(url.searchParams.get("skip"));
      if (skip > 0) return [];
      return [
        {
          id: "lever-1",
          text: "Security Engineer",
          categories: {
            location: "Berlin",
            allLocations: ["Berlin", "Remote - EU"],
            commitment: "Full-time",
            team: "Security",
            department: "Engineering",
          },
          country: "Germany",
          descriptionPlain: "Kubernetes and CrowdStrike.",
          hostedUrl: "https://jobs.eu.lever.co/acme/lever-1",
          applyUrl: "https://jobs.eu.lever.co/acme/lever-1/apply",
          workplaceType: "hybrid",
          salaryRange: { min: 100000, max: 130000, currency: "EUR", interval: "year" },
        },
      ];
    });
    const result = await new LeverPublicJobsAdapter().retrieve({
      board: board("lever_public_jobs", "acme", "https://jobs.eu.lever.co/acme", "eu"),
      configuration: configuration(),
      client,
    });
    expect(requests[0]?.url).toContain("https://api.eu.lever.co/v0/postings/acme?mode=json");
    expect(requests.every((request) => request.method === "GET")).toBe(true);
    expect(
      requests.every((request) => !/apply|candidate/iu.test(new URL(request.url).pathname)),
    ).toBe(true);
    expect(result.rawJobs[0]).toMatchObject({
      department: "Engineering",
      team: "Security",
      workplaceType: "hybrid",
    });
  });
});

describe("Workable public jobs", () => {
  it("uses only the public account endpoint and normalizes public fields", async () => {
    const requests: string[] = [];
    const client = jsonClient((url) => {
      requests.push(url.toString());
      return {
        name: "Acme",
        jobs: [
          {
            title: "Marketing Operations Manager",
            code: "MKT-1",
            shortcode: "abc",
            country: "United States",
            state: "California",
            city: "San Francisco",
            department: "Marketing",
            telecommuting: true,
            published_on: "2026-08-02",
            created_at: "2026-08-01",
            url: "https://apply.workable.com/acme/j/abc",
            application_url: "https://apply.workable.com/acme/j/abc/apply",
            description: "<p>HubSpot and Salesforce.</p>",
            employment_type: "Full-time",
            function: "Marketing",
            experience: "Mid-Senior level",
            workplace_type: "remote",
          },
        ],
      };
    });
    const result = await new WorkablePublicJobsAdapter().retrieve({
      board: board("workable_public_jobs", "acme", "https://apply.workable.com/acme"),
      configuration: configuration(),
      client,
    });
    expect(requests).toEqual(["https://www.workable.com/api/accounts/acme?details=true"]);
    expect(requests.some((url) => url.includes("/spi/"))).toBe(false);
    expect(result.rawJobs[0]).toMatchObject({
      department: "Marketing",
      function: "Marketing",
      workplaceType: "remote",
    });
  });
});

describe("SmartRecruiters authenticated-free postings", () => {
  it("returns auth_missing without a key and does not make a request", async () => {
    let called = false;
    const client = jsonClient(() => {
      called = true;
      return {};
    });
    const result = await new SmartRecruitersPostingApiAdapter().retrieve({
      board: board(
        "smartrecruiters_posting_api",
        "Acme",
        "https://careers.smartrecruiters.com/Acme",
      ),
      configuration: configuration(),
      client,
    });
    expect(result.outcome).toBe("auth_missing");
    expect(result.requests).toBe(0);
    expect(called).toBe(false);
  });

  it("uses the configured token only in the approved header and never calls candidate/application endpoints", async () => {
    const requests: Array<{ url: string; token: string | null; method: string }> = [];
    const client = jsonClient((url, init) => {
      const headers = new Headers(init?.headers);
      requests.push({
        url: url.toString(),
        token: headers.get("x-smarttoken"),
        method: String(init?.method ?? "GET"),
      });
      return {
        content: [
          {
            id: "sr-1",
            title: "Director of Sales",
            department: { label: "Sales" },
            location: { city: "London", country: "UK" },
            publicationDate: "2026-08-01T00:00:00Z",
            jobAdUrl: "https://careers.smartrecruiters.com/Acme/sr-1",
            jobAd: { sections: { jobDescription: { text: "Salesforce leadership." } } },
          },
        ],
      };
    });
    const result = await new SmartRecruitersPostingApiAdapter().retrieve({
      board: board(
        "smartrecruiters_posting_api",
        "Acme",
        "https://careers.smartrecruiters.com/Acme",
      ),
      configuration: configuration({ DISCOVERY_SMARTRECRUITERS_API_KEY: "doctor-secret" }),
      client,
    });
    expect(result.rawJobs).toHaveLength(1);
    expect(requests[0]?.token).toBe("doctor-secret");
    expect(requests.every((request) => request.method === "GET")).toBe(true);
    expect(
      requests.every(
        (request) => !/(?:candidate|application|apply)/iu.test(new URL(request.url).pathname),
      ),
    ).toBe(true);
  });
});
