import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ContentParseTelemetryV1Schema,
  StructuredContentArtifactV1Schema,
} from "../../src/extraction/index.js";
import {
  contentParseTelemetryOutputPath,
  runDiscoveryFromFile,
  structuredContentOutputPath,
} from "../../src/cli/run-discovery.js";
import {
  ScriptedConnector,
  StaticPublicDnsResolver,
  usefulHtml,
} from "../extraction/test-helpers.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map(async (path) => await rm(path, { recursive: true, force: true })),
  );
});

describe("discover CLI structured-content composition root", () => {
  it("writes validated structured content and parse telemetry sidecars atomically", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-structured-cli-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.search-results.v2.json");
    const extractionConnector = new ScriptedConnector(
      Array.from({ length: 2 }, () => ({
        headers: { "content-type": "text/html; charset=utf-8" },
        body: usefulHtml,
      })),
    );
    const structuredConnector = new ScriptedConnector(
      Array.from({ length: 2 }, () => ({
        headers: { "content-type": "text/html; charset=utf-8" },
        body: usefulHtml,
      })),
    );
    const run = await runDiscoveryFromFile("examples/video-editing.json", output, {
      providerMode: "fixture_only",
      extractionMode: "selected_public_pages",
      maximumExtractions: 2,
      structuredContentMode: "selected_resources",
      maximumStructuredResources: 2,
      maximumDocumentResources: 1,
      environment: {
        DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "2",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
        DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
        DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "false",
      },
      extractionDependencies: {
        dnsResolver: new StaticPublicDnsResolver(),
        connector: extractionConnector,
      },
      structuredDependencies: {
        dnsResolver: new StaticPublicDnsResolver(),
        connector: structuredConnector,
      },
    });

    expect(run.structuredContentMode).toBe("selected_resources");
    expect(run.structuredContentPath).toBe(structuredContentOutputPath(output));
    expect(run.contentParseTelemetryPath).toBe(contentParseTelemetryOutputPath(output));
    if (run.structuredContentPath === undefined || run.contentParseTelemetryPath === undefined) {
      throw new Error("Structured sidecar paths were not returned.");
    }
    const structured = StructuredContentArtifactV1Schema.parse(
      JSON.parse(await readFile(run.structuredContentPath, "utf8")) as unknown,
    );
    const telemetry = ContentParseTelemetryV1Schema.parse(
      JSON.parse(await readFile(run.contentParseTelemetryPath, "utf8")) as unknown,
    );
    expect(structured.summary.htmlResources).toBe(2);
    expect(structured.summary.documentResources).toBe(0);
    expect(
      structured.items.every((item) => item.markdown?.generationMethod === "sanitized_html_to_gfm"),
    ).toBe(true);
    expect(telemetry.totals.htmlAttempts).toBe(2);
    expect(telemetry.totals.parserWorkerStarts).toBe(0);
  });

  it("keeps structured parsing disabled by default", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-structured-default-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.search-results.v2.json");
    const run = await runDiscoveryFromFile("examples/video-editing.json", output, {
      providerMode: "fixture_only",
      environment: {},
    });
    expect(run.structuredContentMode).toBe("none");
    await expect(readFile(structuredContentOutputPath(output), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
