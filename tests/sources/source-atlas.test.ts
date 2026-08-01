import { describe, expect, it } from "vitest";
import { FIXTURE_SOURCE_ATLAS, SourceAtlasRegistry } from "../../src/sources/index.js";

describe("fixture Source Atlas", () => {
  it("contains only fictional invalid domains and declared risk metadata", () => {
    const entries = new SourceAtlasRegistry().list();
    expect(entries.length).toBeGreaterThanOrEqual(8);
    expect(entries.every((entry) => new URL(entry.baseUrl).hostname.endsWith(".invalid"))).toBe(
      true,
    );
    expect(entries.every((entry) => entry.riskLevel.length > 0)).toBe(true);
    expect(FIXTURE_SOURCE_ATLAS.some((entry) => entry.credibility === "official")).toBe(true);
  });
});
