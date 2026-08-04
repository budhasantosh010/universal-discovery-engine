import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCliArguments } from "../../src/cli/arguments.js";
import {
  crawlFrontierOutputPath,
  extractedContentOutputPath,
  extractionTelemetryOutputPath,
  runDiscoveryFromFile,
} from "../../src/cli/run-discovery.js";
import {
  CrawlFrontierArtifactV1Schema,
  ExtractedContentArtifactV1Schema,
  ExtractionRunTelemetryV1Schema,
  PublicHttpFetcher,
  PublicUrlSafetyValidator,
  parseExtractionConfiguration,
} from "../../src/extraction/index.js";
import { ScriptedConnector, StaticPublicDnsResolver, usefulHtml } from "./test-helpers.js";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("C1-I CLI extraction options", () => {
  it("parses explicit extraction arguments", () => {
    expect(
      parseCliArguments([
        "request.json",
        "--provider-mode",
        "live_search",
        "--provider-policy",
        "free_only",
        "--extraction-mode",
        "selected_public_pages",
        "--max-extractions",
        "3",
      ]),
    ).toMatchObject({
      inputPath: "request.json",
      providerMode: "live_search",
      providerPolicy: "free_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 3,
    });
  });

  it.each([
    [["request.json", "--extraction-mode", "crawl_all"], /none or selected_public_pages/u],
    [["request.json", "--max-extractions", "0"], /integer from 1 to 100/u],
    [["request.json", "--max-extractions", "3"], /requires --extraction-mode/u],
  ])("rejects invalid extraction arguments %#", (arguments_, pattern) => {
    expect(() => parseCliArguments(arguments_)).toThrow(pattern);
  });

  it("keeps search-only output unchanged when extraction defaults to none", async () => {
    const directory = await mkdtemp(join(tmpdir(), "c1i-cli-none-"));
    directories.push(directory);
    const output = resolve(directory, "search-results.v2.json");
    const run = await runDiscoveryFromFile(resolve("examples", "video-editing.json"), output, {
      providerMode: "fixture_only",
      environment: {},
    });
    expect(run.extractionMode).toBe("none");
    await expect(readFile(output, "utf8")).resolves.toContain(
      '"artifactKind": "search_results.v2"',
    );
    await expect(readFile(crawlFrontierOutputPath(output), "utf8")).rejects.toThrow();
  });

  it("writes all extraction companions atomically through the existing discover flow", async () => {
    const directory = await mkdtemp(join(tmpdir(), "c1i-cli-selected-"));
    directories.push(directory);
    const output = resolve(directory, "search-results.v2.json");
    const environment = {
      DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
      DISCOVERY_EXTRACTION_MAX_URLS: "2",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "2",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
      DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
      DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "false",
      DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
    };
    const config = parseExtractionConfiguration(environment);
    const connector = new ScriptedConnector([{ body: usefulHtml }, { body: usefulHtml }]);
    const fetcher = new PublicHttpFetcher(
      config,
      new PublicUrlSafetyValidator(new StaticPublicDnsResolver()),
      connector,
      () => new Date("2026-08-01T00:00:00.000Z"),
    );
    const run = await runDiscoveryFromFile(resolve("examples", "video-editing.json"), output, {
      providerMode: "fixture_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 2,
      environment,
      extractionDependencies: { fetcher },
    });
    expect(run.extractionMode).toBe("selected_public_pages");
    const frontier = CrawlFrontierArtifactV1Schema.parse(
      JSON.parse(await readFile(crawlFrontierOutputPath(output), "utf8")) as unknown,
    );
    const extracted = ExtractedContentArtifactV1Schema.parse(
      JSON.parse(await readFile(extractedContentOutputPath(output), "utf8")) as unknown,
    );
    const telemetry = ExtractionRunTelemetryV1Schema.parse(
      JSON.parse(await readFile(extractionTelemetryOutputPath(output), "utf8")) as unknown,
    );
    expect(frontier.summary.selected).toBeLessThanOrEqual(2);
    expect(extracted.frontierArtifactId).toBe(frontier.artifactId);
    expect(telemetry.extractedContentArtifactId).toBe(extracted.artifactId);
    expect(connector.requests.length).toBe(frontier.summary.selected);
  });

  it("uses the required companion filename convention", () => {
    const output = "C:/run/search-results.v2.json";
    expect(crawlFrontierOutputPath(output)).toBe("C:/run/crawl-frontier.v1.json");
    expect(extractedContentOutputPath(output)).toBe("C:/run/extracted-content.v1.json");
    expect(extractionTelemetryOutputPath(output)).toBe("C:/run/extraction-run-telemetry.v1.json");
  });
});
