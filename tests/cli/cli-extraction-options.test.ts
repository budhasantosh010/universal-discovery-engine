import { beforeEach, describe, expect, it, vi } from "vitest";

const { runDiscoveryFromFile, loadProjectEnvironment } = vi.hoisted(() => ({
  runDiscoveryFromFile: vi.fn(),
  loadProjectEnvironment: vi.fn(() => ({})),
}));

vi.mock("../../src/config/index.js", () => ({ loadProjectEnvironment }));
vi.mock("../../src/cli/run-discovery.js", () => ({ runDiscoveryFromFile }));
vi.mock("../../src/cli/print-summary.js", () => ({
  formatDiscoverySummary: vi.fn(() => "discovery complete"),
}));

import { main } from "../../src/cli/index.js";

beforeEach(() => {
  vi.clearAllMocks();
  loadProjectEnvironment.mockReturnValue({});
  runDiscoveryFromFile.mockResolvedValue({
    result: { artifact: { requestId: "req_cli_extraction" } },
    outputPath: "output.search-results.v2.json",
    providerMode: "fixture_only",
    providerPolicy: "free_only",
    extractionMode: "selected_public_pages",
    frontierPath: "crawl-frontier.v1.json",
    extractedContentPath: "extracted-content.v1.json",
    extractionTelemetryPath: "extraction-run-telemetry.v1.json",
    structuredContentMode: "selected_resources",
    structuredContentPath: "structured-content.v1.json",
    contentParseTelemetryPath: "content-parse-telemetry.v1.json",
  });
});

describe("CLI extraction option forwarding", () => {
  it("passes parsed extraction mode and maximum into the discovery runner", async () => {
    const code = await main([
      "request.json",
      "--provider-mode",
      "fixture_only",
      "--extraction-mode",
      "selected_public_pages",
      "--max-extractions",
      "2",
      "--output",
      "output.search-results.v2.json",
    ]);

    expect(code).toBe(0);
    expect(runDiscoveryFromFile).toHaveBeenCalledWith(
      "request.json",
      "output.search-results.v2.json",
      expect.objectContaining({
        providerMode: "fixture_only",
        extractionMode: "selected_public_pages",
        maximumExtractions: 2,
        environment: {},
      }),
    );
  });

  it("forwards structured parsing mode and budgets through the existing discover command", async () => {
    const code = await main([
      "request.json",
      "--provider-mode",
      "fixture_only",
      "--extraction-mode",
      "selected_public_pages",
      "--structured-content-mode",
      "selected_resources",
      "--max-extractions",
      "8",
      "--max-structured-resources",
      "6",
      "--max-document-resources",
      "3",
    ]);

    expect(code).toBe(0);
    expect(runDiscoveryFromFile).toHaveBeenCalledWith(
      "request.json",
      undefined,
      expect.objectContaining({
        extractionMode: "selected_public_pages",
        maximumExtractions: 8,
        structuredContentMode: "selected_resources",
        maximumStructuredResources: 6,
        maximumDocumentResources: 3,
      }),
    );
  });

  it("rejects structured parsing without selected public-page extraction", async () => {
    const code = await main(["request.json", "--structured-content-mode", "selected_resources"]);
    expect(code).not.toBe(0);
    expect(runDiscoveryFromFile).not.toHaveBeenCalled();
  });

  it("preserves the default search-only call when extraction options are absent", async () => {
    const code = await main(["request.json"]);

    expect(code).toBe(0);
    const options = runDiscoveryFromFile.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(options).toMatchObject({ providerMode: "fixture_only", environment: {} });
    expect(options).not.toHaveProperty("extractionMode");
    expect(options).not.toHaveProperty("maximumExtractions");
    expect(options).not.toHaveProperty("structuredContentMode");
    expect(options).not.toHaveProperty("maximumStructuredResources");
    expect(options).not.toHaveProperty("maximumDocumentResources");
  });
});
