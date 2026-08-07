/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from "vitest";
import { runDiscovery } from "../../src/runner/index.js";
import {
  buildHiringSourceTargetPlan,
  detectAtsUrl,
  parseSourceAdapterConfiguration,
  SourceAdapterConfigurationError,
  SourceAdapterRegistry,
  SOURCE_ADAPTER_REGISTRY_VERSION,
  registrableDomain,
  sameRegistrableDomain,
} from "../../src/source-adapters/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

function selectedConfiguration(environment: Record<string, string> = {}) {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "hiring",
    ...environment,
  });
}

describe("source-adapter configuration and registry", () => {
  it("defaults to off and validates selected hiring bounds", () => {
    expect(parseSourceAdapterConfiguration({}).mode).toBe("none");
    const configured = selectedConfiguration({
      DISCOVERY_HIRING_MAX_TARGETS: "4",
      DISCOVERY_HIRING_MAX_BOARDS_PER_TARGET: "2",
      DISCOVERY_HIRING_MAX_JOBS_PER_BOARD: "300",
    });
    expect(configured.hiring.maximumTargets).toBe(4);
    expect(configured.hiring.maximumBoardsPerTarget).toBe(2);
    expect(configured.hiring.maximumJobsPerBoard).toBe(300);
    expect(configured.smartRecruiters.apiKey).toBeUndefined();
  });

  it("rejects invalid families, budgets, timeouts, and concurrency", () => {
    expect(() =>
      parseSourceAdapterConfiguration({
        DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
        DISCOVERY_SOURCE_FAMILIES: "community",
      }),
    ).toThrowError(SourceAdapterConfigurationError);
    expect(() => selectedConfiguration({ DISCOVERY_HIRING_MAX_JOBS_PER_BOARD: "1001" })).toThrow(
      /HIRING_JOB_BUDGET_INVALID|integer/u,
    );
    expect(() => selectedConfiguration({ DISCOVERY_HIRING_PROVIDER_TIMEOUT_MS: "999" })).toThrow(
      /HIRING_TIMEOUT_INVALID|integer/u,
    );
    expect(() =>
      selectedConfiguration({
        DISCOVERY_HIRING_MAX_CONCURRENCY: "2",
        DISCOVERY_HIRING_MAX_DOMAIN_CONCURRENCY: "3",
      }),
    ).toThrow(/Domain concurrency/u);
  });

  it("registers every hiring adapter and keeps SmartRecruiters authenticated-free", () => {
    const registry = new SourceAdapterRegistry();
    expect(SOURCE_ADAPTER_REGISTRY_VERSION).toMatch(/^c1-j1/u);
    expect(registry.listByFamily("hiring")).toHaveLength(7);
    expect(registry.get("greenhouse_public_jobs")?.accessCategory).toBe("keyless_free");
    expect(registry.get("smartrecruiters_posting_api")?.accessCategory).toBe("authenticated_free");
    expect(registry.get("smartrecruiters_posting_api")?.authentication.configurationKeys).toEqual([
      "DISCOVERY_SMARTRECRUITERS_API_KEY",
    ]);
  });
});

describe("ATS detection and official-domain helpers", () => {
  it.each([
    ["https://boards.greenhouse.io/acme", "greenhouse_public_jobs", "acme", undefined],
    ["https://jobs.ashbyhq.com/acme", "ashby_public_jobs", "acme", undefined],
    ["https://jobs.lever.co/acme", "lever_public_jobs", "acme", "global"],
    ["https://jobs.eu.lever.co/acme", "lever_public_jobs", "acme", "eu"],
    ["https://apply.workable.com/acme", "workable_public_jobs", "acme", undefined],
    ["https://careers.smartrecruiters.com/Acme", "smartrecruiters_posting_api", "Acme", undefined],
  ])("detects %s", (url, providerId, boardSlug, region) => {
    expect(detectAtsUrl(url)).toMatchObject({ providerId, boardSlug });
    expect(detectAtsUrl(url)?.providerRegion).toBe(region);
  });

  it("compares registrable domains without treating directories as official", () => {
    expect(registrableDomain("careers.example.co.uk")).toBe("example.co.uk");
    expect(sameRegistrableDomain("https://www.example.com/careers", "jobs.example.com")).toBe(true);
    expect(sameRegistrableDomain("https://jobs.example.com", "indeed.com")).toBe(false);
  });
});

describe("deterministic hiring target planning", () => {
  it("selects official and ATS-backed companies deterministically and caps targets", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const template = fixture.artifact.results[0]!;
    const results = [
      {
        ...template,
        id: "result_official_acme",
        title: "Acme",
        url: "https://www.acme.example/careers",
        normalizedUrl: "https://www.acme.example/careers",
        domain: "acme.example",
        authorOrCompany: "Acme",
        credibility: "official" as const,
      },
      {
        ...template,
        id: "result_board_acme",
        title: "Acme jobs",
        url: "https://boards.greenhouse.io/acme",
        normalizedUrl: "https://boards.greenhouse.io/acme",
        domain: "greenhouse.io",
        authorOrCompany: "Acme",
        credibility: "medium" as const,
      },
      {
        ...template,
        id: "result_directory",
        title: "Acme jobs directory",
        url: "https://www.indeed.com/q-acme-jobs.html",
        normalizedUrl: "https://www.indeed.com/q-acme-jobs.html",
        domain: "indeed.com",
        authorOrCompany: "Acme",
        credibility: "medium" as const,
      },
    ];
    const searchResults = {
      ...fixture.artifact,
      results,
      summary: {
        ...fixture.artifact.summary,
        rawResults: results.length,
        dedupedResults: results.length,
      },
    };
    const request = baseRequest({
      subject: { type: "company", name: "Acme", description: "Acme company" },
    });
    const first = buildHiringSourceTargetPlan({
      request,
      searchResults,
      configuration: selectedConfiguration({ DISCOVERY_HIRING_MAX_TARGETS: "1" }),
    });
    const second = buildHiringSourceTargetPlan({
      request,
      searchResults,
      configuration: selectedConfiguration({ DISCOVERY_HIRING_MAX_TARGETS: "1" }),
    });
    expect(first).toStrictEqual(second);
    expect(first.summary.targetsSelected).toBe(1);
    const target = first.targets.find((candidate) => candidate.status === "selected");
    expect(target?.companyDomainHint).toBe("acme.example");
    expect(target?.candidateBoardUrls).toContain("https://boards.greenhouse.io/acme");
    expect(first.targets.some((candidate) => candidate.companyDomainHint === "indeed.com")).toBe(
      false,
    );
  });

  it("keeps an explicit name without a domain as manual-required", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const request = baseRequest({
      subject: { type: "company", name: "Named Only", description: "Named company" },
    });
    const plan = buildHiringSourceTargetPlan({
      request,
      searchResults: { ...fixture.artifact, results: [] },
      configuration: selectedConfiguration(),
    });
    expect(plan.targets[0]).toMatchObject({
      companyNameHint: "Named Only",
      status: "manual_required",
      skipOrFailureCode: "HIRING_TARGET_DOMAIN_MISSING",
    });
  });

  it("accepts an explicitly supplied public ATS URL as a cautious targeting hint", async () => {
    const fixture = await runDiscovery(baseRequest(), createTestContext());
    const request = baseRequest({
      description: "Review public hiring at https://boards.greenhouse.io/discord.",
      subject: {
        type: "company",
        name: "Discord",
        description: "Public board https://boards.greenhouse.io/discord",
      },
    });
    const plan = buildHiringSourceTargetPlan({
      request,
      searchResults: { ...fixture.artifact, results: [] },
      configuration: selectedConfiguration({ DISCOVERY_HIRING_MIN_TARGET_CONFIDENCE: "0.25" }),
    });
    const target = plan.targets.find((candidate) => candidate.companyNameHint === "Discord");
    expect(target).toMatchObject({ status: "selected" });
    expect(target?.candidateBoardUrls).toContain("https://boards.greenhouse.io/discord");
    expect(target?.limitations.join(" ")).toMatch(/targeting hint only/iu);
  });
});
