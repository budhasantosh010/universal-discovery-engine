import { readFile } from "node:fs/promises";
import { SearchResultsArtifactV2Schema } from "../contracts/index.js";
import { createDefaultFixtureContext, runDiscovery, type DiscoveryClock } from "../runner/index.js";
import type { ArchitectureBenchmarkCase } from "./benchmark-case.js";
import type { ArchitectureBenchmarkResult } from "./benchmark-result.js";

const BENCHMARK_CLOCK: DiscoveryClock = {
  now: () => "2026-08-01T00:00:00.000Z",
};

export async function runArchitectureBenchmarkCase(
  benchmarkCase: ArchitectureBenchmarkCase,
): Promise<ArchitectureBenchmarkResult> {
  const request = JSON.parse(await readFile(benchmarkCase.requestPath, "utf8")) as unknown;
  const first = await runDiscovery(request, createDefaultFixtureContext(BENCHMARK_CLOCK));
  const second = await runDiscovery(request, createDefaultFixtureContext(BENCHMARK_CLOCK));
  const artifact = first.artifact;
  const expected = artifact.results.filter((result) =>
    result.url.includes(benchmarkCase.expectedDomainPackId),
  );
  const metrics = {
    contractValid: SearchResultsArtifactV2Schema.safeParse(artifact).success,
    expectedFixtureRecall: Math.min(1, expected.length / benchmarkCase.expectedMinimumResults),
    relevantFixturePrecision:
      artifact.results.length === 0 ? 0 : expected.length / artifact.results.length,
    deduplicationCorrect: artifact.summary.rawResults >= artifact.summary.dedupedResults,
    sourceZoneDiversity: new Set(artifact.results.map((result) => result.sourceZone)).size,
    coverageGapDisclosure: artifact.coverage.confidenceLimitations.length > 0,
    stableOutputOrdering:
      JSON.stringify(first.artifact.results) === JSON.stringify(second.artifact.results),
  };
  const failures: string[] = [];
  if (!metrics.contractValid) failures.push("contract invalid");
  if (metrics.expectedFixtureRecall < 1) failures.push("expected fixture recall below target");
  if (metrics.relevantFixturePrecision < 0.5) failures.push("fixture precision below 0.5");
  if (!metrics.deduplicationCorrect) failures.push("dedupe count invalid");
  if (metrics.sourceZoneDiversity < 2) failures.push("source-zone diversity below 2");
  if (!metrics.coverageGapDisclosure) failures.push("coverage gaps not disclosed");
  if (!metrics.stableOutputOrdering) failures.push("output ordering unstable");
  return { caseId: benchmarkCase.id, passed: failures.length === 0, metrics, failures };
}
