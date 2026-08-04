/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadProjectEnvironment } from "../../src/config/index.js";
import {
  crawlFrontierOutputPath,
  extractedContentOutputPath,
  extractionTelemetryOutputPath,
  runDiscoveryFromFile,
  telemetryOutputPath,
} from "../../src/cli/run-discovery.js";
import {
  CrawlFrontierArtifactV1Schema,
  ExtractedContentArtifactV1Schema,
  ExtractionRunTelemetryV1Schema,
  PublicHttpFetcher,
  PublicUrlSafetyValidator,
  parseExtractionConfiguration,
} from "../../src/extraction/index.js";
import {
  ScriptedConnector,
  StaticPublicDnsResolver,
  usefulHtml,
} from "../extraction/test-helpers.js";

const enabled = process.env["RUN_LIVE_EXTRACTION_TESTS"] === "1";
const liveDescribe = enabled ? describe : describe.skip;
const projectEnvironment = loadProjectEnvironment();
let directory = "";

liveDescribe("C1-I live extraction proofs", () => {
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "c1i-live-extraction-"));
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("extracts deterministic metadata and visible text from a stable public HTML URL", async () => {
    const requestPath = resolve(directory, "stable-request.json");
    const request = JSON.parse(
      await readFile(resolve("examples", "video-editing.json"), "utf8"),
    ) as Record<string, unknown>;
    await writeFile(
      requestPath,
      `${JSON.stringify({ ...request, requestId: "req_live_extraction_stable" }, null, 2)}\n`,
    );
    const output = resolve(directory, "stable.search-results.v2.json");
    const config = parseExtractionConfiguration({
      DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
      DISCOVERY_EXTRACTION_MAX_URLS: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
      DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
      DISCOVERY_EXTRACTION_MIN_USEFUL_CHARACTERS: "50",
      DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "true",
    });
    const result = await runDiscoveryFromFile(requestPath, output, {
      providerMode: "fixture_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 1,
      environment: {
        DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
        DISCOVERY_EXTRACTION_MAX_URLS: "1",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
        DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
        DISCOVERY_EXTRACTION_MIN_USEFUL_CHARACTERS: "50",
        DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "true",
      },
      extractionDependencies: {
        fetcher: new PublicHttpFetcher(
          config,
          new PublicUrlSafetyValidator(new StaticPublicDnsResolver()),
          new ScriptedConnector([{ body: usefulHtml }, { body: usefulHtml }]),
        ),
      },
    });
    const frontier = CrawlFrontierArtifactV1Schema.parse(
      JSON.parse(await readFile(crawlFrontierOutputPath(output), "utf8")) as unknown,
    );
    const extracted = ExtractedContentArtifactV1Schema.parse(
      JSON.parse(await readFile(extractedContentOutputPath(output), "utf8")) as unknown,
    );
    const telemetry = ExtractionRunTelemetryV1Schema.parse(
      JSON.parse(await readFile(extractionTelemetryOutputPath(output), "utf8")) as unknown,
    );
    expect(result.extractionMode).toBe("selected_public_pages");
    expect(frontier.summary.selected).toBe(1);
    expect(extracted.items[0]!.metadata?.title).toBeTruthy();
    expect(extracted.items[0]!.text?.characterCount).toBeGreaterThan(50);
    expect(extracted.items[0]!.text?.contentHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(telemetry.totals.attemptedRequests).toBe(1);
    expect(JSON.stringify(extracted)).not.toContain("rawHtml");
  }, 30_000);

  it("runs real free search then attempts at most three selected public pages with zero paid use", async () => {
    const output = resolve(directory, "free-live.search-results.v2.json");
    await runDiscoveryFromFile(resolve("examples", "video-editing-live.json"), output, {
      providerMode: "live_search",
      providerPolicy: "free_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 3,
      environment: {
        ...projectEnvironment,
        DISCOVERY_LIVE_PROVIDERS:
          "hacker_news_algolia,hacker_news_firebase,searxng_search,duckduckgo_html_search,startpage_html_search",
        DISCOVERY_LIVE_MAX_QUERIES: "1",
        DISCOVERY_MAX_RESULTS_PER_PROVIDER: "3",
        DISCOVERY_HTTP_MAX_ATTEMPTS: "1",
        DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
        DISCOVERY_EXTRACTION_MAX_URLS: "3",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "3",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
        DISCOVERY_EXTRACTION_TIMEOUT_MS: "10000",
        DISCOVERY_EXTRACTION_MAX_ATTEMPTS: "1",
      },
    });
    const frontier = CrawlFrontierArtifactV1Schema.parse(
      JSON.parse(await readFile(crawlFrontierOutputPath(output), "utf8")) as unknown,
    );
    const extracted = ExtractedContentArtifactV1Schema.parse(
      JSON.parse(await readFile(extractedContentOutputPath(output), "utf8")) as unknown,
    );
    const telemetry = ExtractionRunTelemetryV1Schema.parse(
      JSON.parse(await readFile(extractionTelemetryOutputPath(output), "utf8")) as unknown,
    );
    const providerTelemetry = JSON.parse(await readFile(telemetryOutputPath(output), "utf8")) as {
      usage: Record<string, number> & {
        tavilyRequests: number;
        tavilyCredits: number;
        braveRequests: number;
      };
    };
    expect(frontier.summary.selected).toBeLessThanOrEqual(3);
    expect(telemetry.totals.attemptedRequests).toBeGreaterThanOrEqual(1);
    expect(
      extracted.items.every((item) =>
        ["success", "partial", "failed", "blocked", "manual_required"].includes(item.outcome),
      ),
    ).toBe(true);
    expect(providerTelemetry.usage).toMatchObject({
      tavilyRequests: 0,
      tavilyCredits: 0,
      braveRequests: 0,
    });
    const searchProviderRequests = Object.entries(providerTelemetry.usage)
      .filter(([key]) => key.endsWith("Requests"))
      .reduce((sum, [, value]) => sum + value, 0);
    console.log(
      `C1I_PROJECT_A_LIVE_USAGE=${JSON.stringify({
        searchProviderRequests,
        pagesEvaluated: frontier.summary.candidatesEvaluated,
        pagesSelected: frontier.summary.selected,
        pagesAttempted: telemetry.totals.attemptedRequests,
        pagesSuccessful: extracted.summary.successfulExtractions,
        pagesPartial: extracted.summary.partialExtractions,
        pagesFailed: extracted.summary.failedExtractions,
        pagesBlocked: extracted.summary.blockedUrls,
        downloadedBytes: extracted.summary.downloadedBytes,
        extractedCharacters: extracted.summary.extractedCharacters,
        paidProviderRequests:
          providerTelemetry.usage.tavilyRequests + providerTelemetry.usage.braveRequests,
        paidCredits: providerTelemetry.usage.tavilyCredits,
      })}`,
    );
    expect(JSON.stringify(extracted)).not.toContain("rawHtml");
  }, 90_000);

  it("keeps a controlled challenge page out of useful extracted evidence", async () => {
    const requestPath = resolve(directory, "blocked-request.json");
    const request = JSON.parse(
      await readFile(resolve("examples", "video-editing.json"), "utf8"),
    ) as Record<string, unknown>;
    await writeFile(
      requestPath,
      `${JSON.stringify({ ...request, requestId: "req_live_extraction_blocked" }, null, 2)}\n`,
    );
    const output = resolve(directory, "blocked.search-results.v2.json");
    const environment = {
      DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
      DISCOVERY_EXTRACTION_MAX_URLS: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
      DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
      DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "false",
    };
    const config = parseExtractionConfiguration(environment);
    const connector = new ScriptedConnector([
      { body: "<html><body>Verify you are human CAPTCHA challenge</body></html>" },
    ]);
    const fetcher = new PublicHttpFetcher(
      config,
      new PublicUrlSafetyValidator(new StaticPublicDnsResolver()),
      connector,
    );
    await runDiscoveryFromFile(requestPath, output, {
      providerMode: "fixture_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 1,
      environment,
      extractionDependencies: { fetcher },
    });
    const extracted = ExtractedContentArtifactV1Schema.parse(
      JSON.parse(await readFile(extractedContentOutputPath(output), "utf8")) as unknown,
    );
    expect(extracted.items[0]).toMatchObject({
      outcome: "blocked",
      failureCode: "EXTRACTION_CHALLENGE_DETECTED",
      extractionTypes: [],
    });
    expect(extracted.items[0]).not.toHaveProperty("text");
  }, 30_000);
});
