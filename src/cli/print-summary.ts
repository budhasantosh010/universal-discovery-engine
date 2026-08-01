import type { DiscoveryRunResult } from "../runner/index.js";

export function formatDiscoverySummary(result: DiscoveryRunResult, outputPath: string): string {
  const artifact = result.artifact;
  return [
    `request ID: ${artifact.requestId}`,
    `goal: ${artifact.discoveryGoal}`,
    `domain packs: ${artifact.domainPackIds.join(", ")}`,
    `plans generated: ${String(artifact.summary.queriesPlanned)}`,
    `queries executed: ${String(artifact.summary.queriesExecuted)}`,
    `providers used: ${artifact.summary.providersUsed.join(", ") || "none"}`,
    `raw results: ${String(artifact.summary.rawResults)}`,
    `deduped results: ${String(artifact.summary.dedupedResults)}`,
    `warnings: ${String(artifact.warnings.length)}`,
    `coverage gaps: ${String(artifact.coverage.skippedSourceZones.length)}`,
    `output path: ${outputPath}`,
  ].join("\n");
}
