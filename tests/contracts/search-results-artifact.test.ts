import { describe, expect, it } from "vitest";
import { SearchResultsArtifactV2Schema } from "../../src/contracts/index.js";
import { runDiscovery } from "../../src/runner/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

describe("SearchResultsArtifactV2", () => {
  it("validates the runner output as V2", async () => {
    const { artifact } = await runDiscovery(baseRequest(), createTestContext());
    expect(SearchResultsArtifactV2Schema.parse(artifact).artifactKind).toBe("search_results.v2");
    expect(artifact.schemaVersion).toBe("2.0");
  });

  it("rejects V1 identifiers and inconsistent dedupe counts", async () => {
    const { artifact } = await runDiscovery(baseRequest(), createTestContext());
    expect(() =>
      SearchResultsArtifactV2Schema.parse({ ...artifact, schemaVersion: "1.0" }),
    ).toThrow();
    expect(() =>
      SearchResultsArtifactV2Schema.parse({
        ...artifact,
        summary: { ...artifact.summary, dedupedResults: artifact.results.length + 1 },
      }),
    ).toThrow();
  });
});
