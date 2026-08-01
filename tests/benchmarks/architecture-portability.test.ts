import { describe, expect, it } from "vitest";
import { runArchitecturePortabilityBenchmark } from "../../src/benchmarks/index.js";

describe("architecture portability benchmark", () => {
  it("passes deterministic scaffold metrics across seven industries", async () => {
    const results = await runArchitecturePortabilityBenchmark();
    expect(results).toHaveLength(7);
    expect(results.every((result) => result.passed)).toBe(true);
    expect(results.every((result) => result.metrics.contractValid)).toBe(true);
    expect(results.every((result) => result.metrics.stableOutputOrdering)).toBe(true);
  });
});
