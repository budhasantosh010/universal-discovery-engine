import { describe, expect, it } from "vitest";
import { runDiscovery } from "../../src/runner/index.js";
import { createTestContext, loadExample } from "../helpers.js";

const examples = [
  ["video-editing", "content-production"],
  ["saas-sales", "saas-gtm"],
  ["construction-delays", "construction"],
  ["agriculture-irrigation", "agriculture"],
  ["government-procurement", "government-procurement"],
  ["real-estate-land", "real-estate"],
  ["bio-lab-software", "bio-science"],
] as const;

describe("cross-industry portability", () => {
  it.each(examples)("executes %s through the same runner", async (example, pack) => {
    const result = await runDiscovery(await loadExample(example), createTestContext());
    expect(result.artifact.domainPackIds).toContain(pack);
    expect(result.artifact.results.length).toBeGreaterThanOrEqual(5);
    expect(result.artifact.results.every((item) => item.url.includes(`${pack}.invalid`))).toBe(
      true,
    );
    expect(result.artifact.results.some((item) => item.signalIntent === "negative_evidence")).toBe(
      true,
    );
  });
});
