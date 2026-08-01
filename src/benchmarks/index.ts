import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ArchitectureBenchmarkCase } from "./benchmark-case.js";
import { runArchitectureBenchmarkCase } from "./benchmark-runner.js";

export * from "./benchmark-case.js";
export * from "./benchmark-metrics.js";
export * from "./benchmark-result.js";
export * from "./benchmark-runner.js";

export const ARCHITECTURE_BENCHMARK_CASES: ArchitectureBenchmarkCase[] = [
  ["video-editing", "content-production"],
  ["saas-sales", "saas-gtm"],
  ["construction-delays", "construction"],
  ["agriculture-irrigation", "agriculture"],
  ["government-procurement", "government-procurement"],
  ["real-estate-land", "real-estate"],
  ["bio-lab-software", "bio-science"],
].map(([id, pack]) => ({
  id: id ?? "unknown",
  requestPath: resolve("examples", `${id ?? "unknown"}.json`),
  expectedDomainPackId: pack ?? "generic-business",
  expectedMinimumResults: 5,
}));

export async function runArchitecturePortabilityBenchmark() {
  return Promise.all(ARCHITECTURE_BENCHMARK_CASES.map(runArchitectureBenchmarkCase));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const results = await runArchitecturePortabilityBenchmark();
  for (const result of results) {
    console.log(`${result.passed ? "PASS" : "FAIL"} ${result.caseId}`);
  }
  if (results.some((result) => !result.passed)) process.exitCode = 1;
}
