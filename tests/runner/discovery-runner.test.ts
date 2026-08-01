import { describe, expect, it } from "vitest";
import { SearchResultsArtifactV2Schema } from "../../src/contracts/index.js";
import type { DiscoveryProvider } from "../../src/providers/index.js";
import { FixtureProvider, ProviderRegistry } from "../../src/providers/index.js";
import { runDiscovery } from "../../src/runner/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

describe("discovery runner", () => {
  it("runs the complete fixture pipeline and validates V2", async () => {
    const result = await runDiscovery(baseRequest(), createTestContext());
    expect(SearchResultsArtifactV2Schema.parse(result.artifact)).toStrictEqual(result.artifact);
    expect(result.artifact.results.length).toBeGreaterThanOrEqual(5);
    expect(result.artifact.results.every((item) => item.providerCategory === "fixture")).toBe(true);
    expect(result.artifact.warnings).toContain(
      "Fixture data only. No live public source was queried.",
    );
    expect(result.artifact.summary.paidCreditsUsed).toBe(0);
    expect(result.duplicateGroups).toBeGreaterThan(0);
  });

  it("reports unavailable provider modes instead of falling back", async () => {
    const result = await runDiscovery(
      baseRequest({ providerPreference: "free_first" }),
      createTestContext(),
    );
    expect(result.artifact.results).toEqual([]);
    expect(
      result.artifact.warnings.some((warning) => warning.includes("NO_COMPATIBLE_PROVIDER")),
    ).toBe(true);
    expect(result.artifact.coverage.providersUnavailable.length).toBeGreaterThan(0);
  });

  it("preserves successful results when one provider execution fails", async () => {
    const context = createTestContext();
    const delegate = new FixtureProvider(undefined, () => context.clock.now());
    const flakyProvider: DiscoveryProvider = {
      id: delegate.id,
      category: delegate.category,
      capabilities: delegate.capabilities,
      search: ({ plan, signal }) => {
        if (plan.negative) return Promise.reject(new Error("planned fixture failure"));
        return delegate.search(signal ? { plan, signal } : { plan });
      },
    };
    context.providers = new ProviderRegistry([flakyProvider]);

    const result = await runDiscovery(baseRequest(), context);
    expect(result.artifact.results.length).toBeGreaterThan(0);
    expect(
      result.artifact.warnings.some((warning) => warning.includes("planned fixture failure")),
    ).toBe(true);
    expect(result.artifact.providerBreakdown.some((row) => row.errors > 0)).toBe(true);
  });

  it("fails final validation honestly when the injected clock is invalid", async () => {
    const context = createTestContext();
    context.clock = { now: () => "invalid-date" };
    await expect(runDiscovery(baseRequest(), context)).rejects.toThrow();
  });
});
