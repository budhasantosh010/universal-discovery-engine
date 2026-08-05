import { describe, expect, it } from "vitest";
import {
  StructuredContentConfigurationError,
  parseStructuredContentConfiguration,
  publicStructuredContentConfigurationFingerprint,
} from "../../../src/extraction/index.js";

function expectCode(environment: Record<string, string>, code: string): void {
  try {
    parseStructuredContentConfiguration(
      environment,
      undefined,
      undefined,
      undefined,
      process.cwd(),
    );
    throw new Error("Expected structured configuration parsing to fail.");
  } catch (error) {
    expect(error).toBeInstanceOf(StructuredContentConfigurationError);
    expect((error as StructuredContentConfigurationError).code).toBe(code);
  }
}

describe("structured content configuration", () => {
  it("defaults to disabled with bounded deterministic versions", () => {
    const configuration = parseStructuredContentConfiguration(
      {},
      undefined,
      undefined,
      undefined,
      process.cwd(),
    );
    expect(configuration).toMatchObject({
      mode: "none",
      maximumResources: 8,
      maximumDocumentResources: 4,
      maximumDocumentBytes: 20_971_520,
      documentParseTimeoutMs: 30_000,
      anydocWorkerConcurrency: 1,
      anydocVersion: "@firecrawl/anydoc@0.1.6",
      htmlMarkdownRendererVersion: "sanitized_html_to_gfm@1.0.0",
    });
    expect(publicStructuredContentConfigurationFingerprint(configuration)).toMatch(
      /^[a-f0-9]{64}$/u,
    );
  });

  it("accepts selected resources and bounded overrides", () => {
    const configuration = parseStructuredContentConfiguration(
      {
        DISCOVERY_STRUCTURED_CONTENT_MODE: "selected_resources",
        DISCOVERY_STRUCTURED_MAX_RESOURCES: "10",
        DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES: "2",
        DISCOVERY_DOCUMENT_MAX_BYTES: "1048576",
        DISCOVERY_DOCUMENT_PARSE_TIMEOUT_MS: "5000",
        DISCOVERY_ANYDOC_WORKER_CONCURRENCY: "2",
        DISCOVERY_MARKDOWN_MAX_CHARACTERS: "10000",
      },
      undefined,
      undefined,
      undefined,
      process.cwd(),
    );
    expect(configuration).toMatchObject({
      mode: "selected_resources",
      maximumResources: 10,
      maximumDocumentResources: 2,
      maximumDocumentBytes: 1_048_576,
      documentParseTimeoutMs: 5_000,
      anydocWorkerConcurrency: 2,
      maximumMarkdownCharactersPerResource: 10_000,
    });
  });

  it("rejects invalid modes, budgets, timeouts, concurrency, and temp roots", () => {
    expectCode(
      { DISCOVERY_STRUCTURED_CONTENT_MODE: "crawl_everything" },
      "STRUCTURED_CONTENT_MODE_INVALID",
    );
    expectCode(
      {
        DISCOVERY_STRUCTURED_MAX_RESOURCES: "2",
        DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES: "3",
      },
      "STRUCTURED_CONTENT_BUDGET_INVALID",
    );
    expectCode({ DISCOVERY_DOCUMENT_MAX_BYTES: "1024" }, "DOCUMENT_RESPONSE_LIMIT_INVALID");
    expectCode({ DISCOVERY_DOCUMENT_PARSE_TIMEOUT_MS: "999" }, "DOCUMENT_PARSE_TIMEOUT_INVALID");
    expectCode({ DISCOVERY_ANYDOC_WORKER_CONCURRENCY: "3" }, "DOCUMENT_WORKER_CONCURRENCY_INVALID");
    expectCode({ DISCOVERY_MARKDOWN_MAX_CHARACTERS: "9999" }, "STRUCTURED_MARKDOWN_LIMIT_INVALID");
    expectCode({ DISCOVERY_ANYDOC_TEMP_ROOT: "..\\outside" }, "ANYDOC_TEMP_ROOT_INVALID");
  });
});
