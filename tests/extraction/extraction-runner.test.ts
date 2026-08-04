/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from "vitest";
import {
  ExtractionError,
  PublicHttpFetcher,
  PublicUrlSafetyValidator,
  canonicalDigest,
  parseExtractionConfiguration,
  runSelectedPublicPageExtraction,
} from "../../src/extraction/index.js";
import {
  ScriptedConnector,
  StaticPublicDnsResolver,
  publicSearchResults,
  usefulHtml,
} from "./test-helpers.js";

function configuration(overrides: Record<string, string> = {}) {
  return parseExtractionConfiguration({
    DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
    DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
    DISCOVERY_EXTRACTION_MAX_URLS: "3",
    DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "3",
    DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
    DISCOVERY_EXTRACTION_MAX_CONCURRENCY: "1",
    DISCOVERY_EXTRACTION_MAX_DOMAIN_CONCURRENCY: "1",
    DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
    DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "false",
    ...overrides,
  });
}

function runtime(
  definitions: ConstructorParameters<typeof ScriptedConnector>[0],
  config = configuration(),
) {
  const connector = new ScriptedConnector(definitions);
  const fetcher = new PublicHttpFetcher(
    config,
    new PublicUrlSafetyValidator(new StaticPublicDnsResolver()),
    connector,
    () => new Date("2026-08-01T00:00:00.000Z"),
  );
  return { connector, fetcher };
}

describe("C1-I extraction runner", () => {
  it("creates all three cross-linked validated companion artifacts", async () => {
    const search = publicSearchResults(["https://example.com/article"]);
    const config = configuration({
      DISCOVERY_EXTRACTION_MAX_URLS: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
    });
    const { fetcher } = runtime([{ body: usefulHtml }], config);
    const result = await runSelectedPublicPageExtraction(search, config, {
      fetcher,
      now: () => new Date("2026-08-01T00:00:00.000Z"),
    });
    expect(result.frontier.searchResultsDigest).toBe(canonicalDigest(search));
    expect(result.extractedContent.frontierArtifactId).toBe(result.frontier.artifactId);
    expect(result.extractedContent.frontierDigest).toBe(canonicalDigest(result.frontier));
    expect(result.telemetry.frontierArtifactId).toBe(result.frontier.artifactId);
    expect(result.telemetry.extractedContentArtifactId).toBe(result.extractedContent.artifactId);
    expect(result.extractedContent.summary).toMatchObject({
      selectedUrls: 1,
      attemptedUrls: 1,
      successfulExtractions: 1,
      failedExtractions: 0,
    });
    expect(result.extractedContent.items[0]!.text?.contentHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(result)).not.toContain("rawHtml");
  });

  it("keeps stable selection and item IDs across repeated extraction", async () => {
    const search = publicSearchResults(["https://example.com/article"]);
    const config = configuration({
      DISCOVERY_EXTRACTION_MAX_URLS: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
    });
    const firstRuntime = runtime([{ body: usefulHtml }], config);
    const secondRuntime = runtime([{ body: usefulHtml }], config);
    const first = await runSelectedPublicPageExtraction(search, config, {
      fetcher: firstRuntime.fetcher,
      now: () => new Date("2026-08-01T00:00:00.000Z"),
    });
    const second = await runSelectedPublicPageExtraction(search, config, {
      fetcher: secondRuntime.fetcher,
      now: () => new Date("2026-08-02T00:00:00.000Z"),
    });
    expect(first.frontier.items.map((item) => item.frontierItemId)).toEqual(
      second.frontier.items.map((item) => item.frontierItemId),
    );
    expect(first.extractedContent.items.map((item) => item.extractionItemId)).toEqual(
      second.extractedContent.items.map((item) => item.extractionItemId),
    );
  });

  it("continues after one page succeeds, one is blocked, and one times out", async () => {
    const search = publicSearchResults([
      "https://one.example/article",
      "https://two.example/article",
      "https://three.example/article",
    ]);
    const { fetcher } = runtime([
      { body: usefulHtml },
      { error: new ExtractionError("EXTRACTION_ACCESS_FORBIDDEN", "Access forbidden.") },
      {
        error: new ExtractionError("EXTRACTION_TIMEOUT", "Timed out.", {
          retryable: false,
        }),
      },
    ]);
    const result = await runSelectedPublicPageExtraction(search, configuration(), { fetcher });
    expect(result.extractedContent.items.map((item) => item.outcome).sort()).toEqual([
      "blocked",
      "failed",
      "success",
    ]);
    expect(result.extractedContent.summary.successfulExtractions).toBe(1);
    expect(result.extractedContent.summary.failedExtractions).toBe(1);
    expect(result.extractedContent.summary.blockedUrls).toBe(1);
  });

  it("emits a valid warning artifact when all selected pages fail", async () => {
    const search = publicSearchResults([
      "https://one.example/article",
      "https://two.example/article",
    ]);
    const config = configuration({
      DISCOVERY_EXTRACTION_MAX_URLS: "2",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "2",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
    });
    const { fetcher } = runtime(
      [
        { error: new ExtractionError("EXTRACTION_TIMEOUT", "Timed out.") },
        { error: new ExtractionError("EXTRACTION_CHALLENGE_DETECTED", "Challenge.") },
      ],
      config,
    );
    const result = await runSelectedPublicPageExtraction(search, config, { fetcher });
    expect(result.extractedContent.summary.successfulExtractions).toBe(0);
    expect(result.extractedContent.warnings.join(" ")).toMatch(/search snippets remain available/u);
  });

  it("creates a successful no-op artifact when no page is eligible", async () => {
    const search = publicSearchResults(["https://example.com/report.pdf"]);
    const config = configuration({
      DISCOVERY_EXTRACTION_MAX_URLS: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
      DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
    });
    const result = await runSelectedPublicPageExtraction(search, config);
    expect(result.frontier.summary.selected).toBe(0);
    expect(result.extractedContent.items).toEqual([]);
    expect(result.extractedContent.warnings.join(" ")).toMatch(/No public URL met/u);
  });

  it("rejects invocation when extraction is disabled", async () => {
    await expect(
      runSelectedPublicPageExtraction(
        publicSearchResults(["https://example.com/article"]),
        parseExtractionConfiguration({ DISCOVERY_EXTRACTION_MODE: "none" }),
      ),
    ).rejects.toMatchObject({ code: "EXTRACTION_MODE_INVALID" });
  });
});
