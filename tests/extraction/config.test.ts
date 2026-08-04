import { describe, expect, it } from "vitest";
import {
  ExtractionConfigurationError,
  parseExtractionConfiguration,
  publicExtractionConfigurationFingerprint,
} from "../../src/extraction/index.js";

function codeFor(environment: Record<string, string>): string | undefined {
  try {
    parseExtractionConfiguration(environment);
    return undefined;
  } catch (error) {
    return error instanceof ExtractionConfigurationError ? error.code : undefined;
  }
}

describe("C1-I extraction configuration", () => {
  it("defaults to search-only extraction mode", () => {
    const configuration = parseExtractionConfiguration({});
    expect(configuration.mode).toBe("none");
    expect(configuration.maximumUrls).toBe(8);
    expect(configuration.respectRobots).toBe(true);
  });

  it("accepts selected public pages with the documented defaults", () => {
    const configuration = parseExtractionConfiguration({
      DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
    });
    expect(configuration).toMatchObject({
      mode: "selected_public_pages",
      maximumUrls: 8,
      maximumUrlsPerQuery: 3,
      maximumUrlsPerDomain: 2,
      minimumPriority: 0.45,
      timeoutMs: 15_000,
      maximumAttempts: 2,
      maximumConcurrency: 3,
      maximumDomainConcurrency: 1,
      minimumDomainDelayMs: 500,
      maximumRedirects: 5,
      maximumHtmlBytes: 3_145_728,
      maximumTextCharacters: 50_000,
      minimumUsefulCharacters: 200,
      robotsFailurePolicy: "allow_with_warning",
      userAgent: "UniversalDiscoveryEngine/1.0",
    });
  });

  it.each([
    [{ DISCOVERY_EXTRACTION_MODE: "crawl_everything" }, "EXTRACTION_MODE_INVALID"],
    [{ DISCOVERY_EXTRACTION_MAX_URLS: "0" }, "EXTRACTION_BUDGET_INVALID"],
    [
      {
        DISCOVERY_EXTRACTION_MAX_URLS: "2",
        DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "3",
      },
      "EXTRACTION_BUDGET_INVALID",
    ],
    [{ DISCOVERY_EXTRACTION_MIN_PRIORITY: "1.2" }, "EXTRACTION_BUDGET_INVALID"],
    [{ DISCOVERY_EXTRACTION_TIMEOUT_MS: "999" }, "EXTRACTION_TIMEOUT_INVALID"],
    [{ DISCOVERY_EXTRACTION_MAX_ATTEMPTS: "4" }, "EXTRACTION_BUDGET_INVALID"],
    [{ DISCOVERY_EXTRACTION_MAX_CONCURRENCY: "6" }, "EXTRACTION_CONCURRENCY_INVALID"],
    [
      {
        DISCOVERY_EXTRACTION_MAX_CONCURRENCY: "1",
        DISCOVERY_EXTRACTION_MAX_DOMAIN_CONCURRENCY: "2",
      },
      "EXTRACTION_CONCURRENCY_INVALID",
    ],
    [{ DISCOVERY_EXTRACTION_MAX_REDIRECTS: "11" }, "EXTRACTION_REDIRECT_LIMIT_INVALID"],
    [{ DISCOVERY_EXTRACTION_MAX_HTML_BYTES: "1024" }, "EXTRACTION_RESPONSE_LIMIT_INVALID"],
    [{ DISCOVERY_EXTRACTION_MAX_TEXT_CHARACTERS: "999" }, "EXTRACTION_TEXT_LIMIT_INVALID"],
    [
      {
        DISCOVERY_EXTRACTION_MAX_TEXT_CHARACTERS: "1000",
        DISCOVERY_EXTRACTION_MIN_USEFUL_CHARACTERS: "1000",
      },
      "EXTRACTION_TEXT_LIMIT_INVALID",
    ],
    [
      { DISCOVERY_EXTRACTION_ROBOTS_FAILURE_POLICY: "ignore_all" },
      "EXTRACTION_ROBOTS_POLICY_INVALID",
    ],
  ])("rejects invalid configuration %#", (environment, expectedCode) => {
    expect(codeFor(environment)).toBe(expectedCode);
  });

  it("includes public extraction settings in a secret-free fingerprint", () => {
    const first = parseExtractionConfiguration({ DISCOVERY_EXTRACTION_MODE: "none" });
    const second = parseExtractionConfiguration({
      DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
      DISCOVERY_EXTRACTION_MAX_URLS: "3",
    });
    expect(publicExtractionConfigurationFingerprint(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(publicExtractionConfigurationFingerprint(first)).not.toBe(
      publicExtractionConfigurationFingerprint(second),
    );
  });
});
