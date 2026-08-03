import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  loadProjectEnvironment,
  parseLiveProviderConfiguration,
  type LiveProviderConfiguration,
} from "../../src/config/index.js";
import {
  ProviderPolicyTraceV1Schema,
  SearchResultsArtifactV2Schema,
} from "../../src/contracts/index.js";
import { LiveProviderExecutionStore } from "../../src/execution/index.js";
import { ProviderHttpClient } from "../../src/http/index.js";
import {
  DuckDuckGoHtmlClient,
  DuckDuckGoHtmlSearchProvider,
  LiveProviderBudget,
  ProviderError,
  SearxngClient,
  SearxngSearchProvider,
  StartpageHtmlClient,
  StartpageHtmlSearchProvider,
} from "../../src/providers/index.js";
import {
  policyTraceOutputPath,
  runDiscoveryFromFile,
  telemetryOutputPath,
} from "../../src/cli/run-discovery.js";
import type { SearchExecutionPlanV1 } from "../../src/contracts/index.js";

const environment = loadProjectEnvironment();
const enabled = process.env["RUN_LIVE_FREE_PROVIDER_TESTS"] === "1";
const liveDescribe = enabled ? describe : describe.skip;
let configuration: LiveProviderConfiguration;
let temporaryDirectory = "";

function plan(id: string): SearchExecutionPlanV1 {
  return {
    id,
    requestId: "req_live_free_contract",
    subproblemId: `sub_${id}`,
    discoveryGoal: "factual_research",
    query: "video editing workflow automation",
    sourceZone: "general_web",
    searchMethod: "keyword_search",
    signalIntent: "general_relevance",
    searchDepth: "shallow",
    providerPreference: "free_first",
    domainPackIds: ["technology-function"],
    maximumResults: 3,
    stopPolicy: { maximumQueries: 1, maximumResults: 3, maximumExpansionDepth: 0 },
    negative: false,
  };
}

function runtime() {
  const executions = new LiveProviderExecutionStore();
  const budget = new LiveProviderBudget(configuration);
  const http = new ProviderHttpClient({ ...configuration.http, concurrency: 1 });
  return { executions, budget, http };
}

function acceptedDiagnosis(error: unknown, provider: "DDG" | "STARTPAGE"): boolean {
  if (!(error instanceof ProviderError)) return false;
  return provider === "DDG"
    ? ["DDG_CHALLENGE_DETECTED", "DDG_SCHEMA_DRIFT", "DDG_RATE_LIMITED", "DDG_HTTP_ERROR"].includes(
        error.code,
      )
    : [
        "STARTPAGE_CHALLENGE_DETECTED",
        "STARTPAGE_SCHEMA_DRIFT",
        "STARTPAGE_RATE_LIMITED",
        "STARTPAGE_HTTP_ERROR",
      ].includes(error.code);
}

liveDescribe("live free-provider contracts", () => {
  beforeAll(async () => {
    configuration = parseLiveProviderConfiguration(
      {
        ...environment,
        DISCOVERY_PROVIDER_MODE: "live_search",
        DISCOVERY_LIVE_PROVIDER_POLICY: "free_only",
        DISCOVERY_LIVE_PROVIDERS:
          "hacker_news_algolia,hacker_news_firebase,searxng_search,duckduckgo_html_search,startpage_html_search",
        DISCOVERY_HTTP_MAX_ATTEMPTS: "1",
        DISCOVERY_LIVE_MAX_QUERIES: "1",
        DISCOVERY_MAX_RESULTS_PER_PROVIDER: "3",
        DISCOVERY_SEARXNG_MAX_REQUESTS_PER_RUN: "1",
        DISCOVERY_DDG_MAX_REQUESTS_PER_RUN: "1",
        DISCOVERY_STARTPAGE_MAX_REQUESTS_PER_RUN: "1",
      },
      "live_search",
      "free_only",
    );
    temporaryDirectory = await mkdtemp(join(tmpdir(), "discovery-free-live-"));
  });

  afterAll(async () => {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  });

  it.skipIf(!environment["DISCOVERY_SEARXNG_URL"]?.trim())(
    "probes configured SearXNG and normalizes a bounded response",
    async () => {
      const baseUrl = configuration.searxng.baseUrl;
      if (!baseUrl) throw new Error("SearXNG test was enabled without a configured URL.");
      const { executions, budget, http } = runtime();
      const provider = new SearxngSearchProvider(
        new SearxngClient(
          http,
          budget,
          baseUrl,
          configuration.searxng.timeoutMs,
          configuration.responseLimits.maximumJsonBytes,
        ),
        3,
        executions,
      );
      const results = await provider.search({ plan: plan("searxng") });
      expect(results.length).toBeLessThanOrEqual(3);
      expect(results.every((result) => result.providerId === "searxng_search")).toBe(true);
    },
    30_000,
  );

  it("probes DuckDuckGo once and returns results or a recognized diagnosis", async () => {
    const { executions, budget, http } = runtime();
    const provider = new DuckDuckGoHtmlSearchProvider(
      new DuckDuckGoHtmlClient(
        http,
        budget,
        configuration.duckDuckGo.timeoutMs,
        configuration.responseLimits.maximumHtmlBytes,
      ),
      3,
      executions,
    );
    try {
      const results = await provider.search({ plan: plan("ddg") });
      expect(results.length).toBeLessThanOrEqual(3);
      expect(results.every((result) => result.providerId === "duckduckgo_html_search")).toBe(true);
    } catch (error) {
      expect(acceptedDiagnosis(error, "DDG")).toBe(true);
    }
  }, 30_000);

  it("probes Startpage once and returns results or a recognized diagnosis", async () => {
    const { executions, budget, http } = runtime();
    const provider = new StartpageHtmlSearchProvider(
      new StartpageHtmlClient(
        http,
        budget,
        configuration.startpage.timeoutMs,
        configuration.responseLimits.maximumHtmlBytes,
      ),
      3,
      executions,
    );
    try {
      const results = await provider.search({ plan: plan("startpage") });
      expect(results.length).toBeLessThanOrEqual(3);
      expect(results.every((result) => result.providerId === "startpage_html_search")).toBe(true);
    } catch (error) {
      expect(acceptedDiagnosis(error, "STARTPAGE")).toBe(true);
    }
  }, 30_000);

  it("creates a real free-only V2 artifact without paid provider attempts", async () => {
    const outputPath = resolve(temporaryDirectory, "free-only.search-results.v2.json");
    await runDiscoveryFromFile(resolve("examples", "video-editing-live.json"), outputPath, {
      providerMode: "live_search",
      providerPolicy: "free_only",
      environment: {
        ...environment,
        DISCOVERY_LIVE_PROVIDERS:
          "hacker_news_algolia,hacker_news_firebase,searxng_search,duckduckgo_html_search,startpage_html_search",
        DISCOVERY_HTTP_MAX_ATTEMPTS: "1",
        DISCOVERY_LIVE_MAX_QUERIES: "1",
        DISCOVERY_MAX_RESULTS_PER_PROVIDER: "3",
      },
    });
    const artifact = SearchResultsArtifactV2Schema.parse(
      JSON.parse(await readFile(outputPath, "utf8")) as unknown,
    );
    const telemetry = JSON.parse(await readFile(telemetryOutputPath(outputPath), "utf8")) as {
      providerExecutions: Array<{ providerId: string }>;
      usage: { tavilyRequests: number; braveRequests: number; tavilyCredits: number };
    };
    const trace = ProviderPolicyTraceV1Schema.parse(
      JSON.parse(await readFile(policyTraceOutputPath(outputPath), "utf8")) as unknown,
    );
    expect(artifact.artifactKind).toBe("search_results.v2");
    expect(artifact.schemaVersion).toBe("2.0");
    expect(artifact.summary.providersUsed).not.toContain("fixture_search_provider");
    expect(artifact.summary.paidCreditsUsed).toBe(0);
    expect(telemetry.usage).toMatchObject({
      tavilyRequests: 0,
      braveRequests: 0,
      tavilyCredits: 0,
    });
    expect(
      telemetry.providerExecutions.some((execution) => /tavily|brave/.test(execution.providerId)),
    ).toBe(false);
    expect(trace.providerPolicy).toBe("free_only");
    expect(trace.paidProviderAttempted).toBe(false);
    expect(artifact.coverage).toBeDefined();
  }, 60_000);
});
