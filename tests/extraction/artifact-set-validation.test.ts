/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from "vitest";
import {
  ExtractionArtifactValidationError,
  PublicHttpFetcher,
  PublicUrlSafetyValidator,
  canonicalDigest,
  parseExtractionConfiguration,
  runSelectedPublicPageExtraction,
  validateExtractionArtifactSet,
} from "../../src/extraction/index.js";
import {
  ScriptedConnector,
  StaticPublicDnsResolver,
  publicSearchResults,
  usefulHtml,
} from "./test-helpers.js";

const configuration = parseExtractionConfiguration({
  DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
  DISCOVERY_EXTRACTION_MAX_URLS: "1",
  DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "1",
  DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "1",
  DISCOVERY_EXTRACTION_MIN_PRIORITY: "0",
  DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "false",
  DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
});

async function validSet() {
  const searchResults = publicSearchResults(["https://example.com/article"]);
  const connector = new ScriptedConnector([{ body: usefulHtml }]);
  const fetcher = new PublicHttpFetcher(
    configuration,
    new PublicUrlSafetyValidator(new StaticPublicDnsResolver()),
    connector,
    () => new Date("2026-08-01T00:00:00.000Z"),
  );
  const artifacts = await runSelectedPublicPageExtraction(searchResults, configuration, {
    fetcher,
    now: () => new Date("2026-08-01T00:00:00.000Z"),
  });
  return { searchResults, ...artifacts };
}

function failureCode(operation: () => unknown): string | undefined {
  try {
    operation();
    return undefined;
  } catch (error) {
    return error instanceof ExtractionArtifactValidationError ? error.code : undefined;
  }
}

describe("C1-I cross-artifact validation", () => {
  it("accepts a complete valid companion set", async () => {
    const value = await validSet();
    const validated = validateExtractionArtifactSet(
      value.searchResults,
      value.frontier,
      value.extractedContent,
      value.telemetry,
    );
    expect(validated.frontier.artifactId).toBe(value.frontier.artifactId);
    expect(validated.extractedContent.artifactId).toBe(value.extractedContent.artifactId);
    expect(validated.telemetry.artifactId).toBe(value.telemetry.artifactId);
  });

  it("rejects a request mismatch", async () => {
    const value = await validSet();
    const extracted = structuredClone(value.extractedContent);
    extracted.requestId = "req_wrong";
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          extracted,
          value.telemetry,
        ),
      ),
    ).toBe("EXTRACTED_CONTENT_MISMATCH");
  });

  it("rejects a search-results digest mismatch", async () => {
    const value = await validSet();
    const frontier = structuredClone(value.frontier);
    frontier.searchResultsDigest = "0".repeat(64);
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          frontier,
          value.extractedContent,
          value.telemetry,
        ),
      ),
    ).toBe("FRONTIER_SEARCH_RESULTS_DIGEST_MISMATCH");
  });

  it("rejects an orphan frontier source result", async () => {
    const value = await validSet();
    const frontier = structuredClone(value.frontier);
    frontier.items[0]!.sourceResultId = "result_missing";
    const extracted = structuredClone(value.extractedContent);
    extracted.frontierDigest = canonicalDigest(frontier);
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(value.searchResults, frontier, extracted, value.telemetry),
      ),
    ).toBe("FRONTIER_RESULT_ID_MISSING");
  });

  it("rejects an orphan extraction frontier item", async () => {
    const value = await validSet();
    const extracted = structuredClone(value.extractedContent);
    extracted.items[0]!.frontierItemId = "frontier_missing";
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          extracted,
          value.telemetry,
        ),
      ),
    ).toBe("EXTRACTED_CONTENT_MISMATCH");
  });

  it("rejects a private URL in an imported extraction artifact", async () => {
    const value = await validSet();
    const extracted = structuredClone(value.extractedContent);
    extracted.items[0]!.finalUrl = "http://127.0.0.1/private";
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          extracted,
          value.telemetry,
        ),
      ),
    ).toBe("EXTRACTION_PRIVATE_URL_REJECTED");
  });

  it("rejects raw HTML even before relationship validation", async () => {
    const value = await validSet();
    const extracted = structuredClone(value.extractedContent) as unknown as Record<string, unknown>;
    const items = extracted["items"] as Array<Record<string, unknown>>;
    items[0]!["rawHtml"] = "<html>not allowed</html>";
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          extracted,
          value.telemetry,
        ),
      ),
    ).toBe("EXTRACTED_CONTENT_INVALID");
  });

  it("rejects an incorrect content hash", async () => {
    const value = await validSet();
    const extracted = structuredClone(value.extractedContent);
    extracted.items[0]!.text!.contentHash = "f".repeat(64);
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          extracted,
          value.telemetry,
        ),
      ),
    ).toBe("EXTRACTION_CONTENT_HASH_MISMATCH");
  });

  it("rejects telemetry totals that disagree with extracted content", async () => {
    const value = await validSet();
    const telemetry = structuredClone(value.telemetry);
    telemetry.totals.downloadedBytes += 1;
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          value.extractedContent,
          telemetry,
        ),
      ),
    ).toBe("EXTRACTION_TELEMETRY_MISMATCH");
  });

  it("rejects duplicate companion artifact IDs", async () => {
    const value = await validSet();
    const telemetry = structuredClone(value.telemetry);
    telemetry.artifactId = value.frontier.artifactId;
    expect(
      failureCode(() =>
        validateExtractionArtifactSet(
          value.searchResults,
          value.frontier,
          value.extractedContent,
          telemetry,
        ),
      ),
    ).toBe("EXTRACTED_CONTENT_MISMATCH");
  });
});
