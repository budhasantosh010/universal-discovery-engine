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

const runLive = process.env["RUN_LIVE_HIRING_PROVIDER_TESTS"] === "1";
const describeLive = runLive ? describe : describe.skip;

function configuration() {
  return parseSourceAdapterConfiguration({
    ...process.env,
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "hiring",
    DISCOVERY_HIRING_MAX_JOBS_PER_BOARD: "25",
    DISCOVERY_HIRING_MAX_TOTAL_JOBS: "100",
    DISCOVERY_HIRING_PROVIDER_TIMEOUT_MS: "20000",
  });
}

function board(input: {
  providerId: HiringProviderIdV1;
  slug: string;
  url: string;
  region?: string;
}): JobBoardSourceV1 {
  return {
    boardId: `live_${input.providerId}`,
    targetId: `live_target_${input.providerId}`,
    providerId: input.providerId,
    accessCategory:
      input.providerId === "smartrecruiters_posting_api" ? "authenticated_free" : "keyless_free",
    boardSlug: input.slug,
    ...(input.region === undefined ? {} : { providerRegion: input.region }),
    publicBoardUrl: input.url,
    companyNameHint: "Public live test target",
    relationshipConfidence: 1,
    relationshipEvidence: [
      {
        type: "board_metadata_match",
        description: "Operator-configured public live test target.",
        confidence: 1,
      },
    ],
    status: "validated",
    limitations: ["Live test identifiers are supplied explicitly through environment variables."],
  };
}

const client = new ProviderHttpClient({ timeoutMs: 20_000, maxAttempts: 2, concurrency: 2 });

describeLive("public hiring provider live proofs", () => {
  it("fetches and normalizes a configured Greenhouse public board", async () => {
    const slug = process.env["DISCOVERY_TEST_GREENHOUSE_BOARD"];
    if (!slug) return;
    const result = await new GreenhousePublicJobsAdapter().retrieve({
      board: board({
        providerId: "greenhouse_public_jobs",
        slug,
        url: `https://boards.greenhouse.io/${encodeURIComponent(slug)}`,
      }),
      configuration: configuration(),
      client,
    });
    expect(result.requests).toBeGreaterThan(0);
    expect(result.rawJobs.every((job) => job.sourceProviderId === "greenhouse_public_jobs")).toBe(
      true,
    );
  });

  it("fetches and normalizes a configured Ashby public board", async () => {
    const slug = process.env["DISCOVERY_TEST_ASHBY_BOARD"];
    if (!slug) return;
    const result = await new AshbyPublicJobsAdapter().retrieve({
      board: board({
        providerId: "ashby_public_jobs",
        slug,
        url: `https://jobs.ashbyhq.com/${encodeURIComponent(slug)}`,
      }),
      configuration: configuration(),
      client,
    });
    expect(result.requests).toBeGreaterThan(0);
    expect(result.rawJobs.every((job) => job.sourceProviderId === "ashby_public_jobs")).toBe(true);
  });

  it("fetches and normalizes a configured Lever public site", async () => {
    const slug = process.env["DISCOVERY_TEST_LEVER_SITE"];
    if (!slug) return;
    const region = process.env["DISCOVERY_TEST_LEVER_REGION"] === "eu" ? "eu" : "global";
    const result = await new LeverPublicJobsAdapter().retrieve({
      board: board({
        providerId: "lever_public_jobs",
        slug,
        region,
        url:
          region === "eu"
            ? `https://jobs.eu.lever.co/${encodeURIComponent(slug)}`
            : `https://jobs.lever.co/${encodeURIComponent(slug)}`,
      }),
      configuration: configuration(),
      client,
    });
    expect(result.requests).toBeGreaterThan(0);
    expect(result.rawJobs.every((job) => job.sourceProviderId === "lever_public_jobs")).toBe(true);
  });

  it("fetches and normalizes a configured Workable public account", async () => {
    const slug = process.env["DISCOVERY_TEST_WORKABLE_SUBDOMAIN"];
    if (!slug) return;
    const result = await new WorkablePublicJobsAdapter().retrieve({
      board: board({
        providerId: "workable_public_jobs",
        slug,
        url: `https://apply.workable.com/${encodeURIComponent(slug)}`,
      }),
      configuration: configuration(),
      client,
    });
    expect(result.requests).toBeGreaterThan(0);
    expect(result.rawJobs.every((job) => job.sourceProviderId === "workable_public_jobs")).toBe(
      true,
    );
  });

  it("runs SmartRecruiters only with both a configured company and key", async () => {
    const slug = process.env["DISCOVERY_TEST_SMARTRECRUITERS_COMPANY"];
    const configured = configuration();
    if (!slug || configured.smartRecruiters.apiKey === undefined) return;
    const result = await new SmartRecruitersPostingApiAdapter().retrieve({
      board: board({
        providerId: "smartrecruiters_posting_api",
        slug,
        url: `https://careers.smartrecruiters.com/${encodeURIComponent(slug)}`,
      }),
      configuration: configured,
      client,
    });
    expect(result.outcome).not.toBe("auth_missing");
    expect(result.requests).toBeGreaterThan(0);
  });
});
