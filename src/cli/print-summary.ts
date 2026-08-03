import type { LiveProviderPolicy, ProviderRuntimeMode } from "../config/index.js";
import type { DiscoveryRunResult } from "../runner/index.js";

export function formatDiscoverySummary(
  result: DiscoveryRunResult,
  outputPath: string,
  options: {
    providerMode?: ProviderRuntimeMode;
    providerPolicy?: LiveProviderPolicy;
    telemetryPath?: string;
    policyTracePath?: string;
  } = {},
): string {
  const artifact = result.artifact;
  return [
    `request ID: ${artifact.requestId}`,
    `goal: ${artifact.discoveryGoal}`,
    `provider mode: ${options.providerMode ?? "fixture_only"}`,
    `provider policy: ${options.providerPolicy ?? "free_only"}`,
    `domain packs: ${artifact.domainPackIds.join(", ")}`,
    `plans generated: ${String(artifact.summary.queriesPlanned)}`,
    `queries executed: ${String(artifact.summary.queriesExecuted)}`,
    `providers used: ${artifact.summary.providersUsed.join(", ") || "none"}`,
    `raw results: ${String(artifact.summary.rawResults)}`,
    `deduped results: ${String(artifact.summary.dedupedResults)}`,
    `paid credits reported: ${String(artifact.summary.paidCreditsUsed)}`,
    `warnings: ${String(artifact.warnings.length)}`,
    `coverage gaps: ${String(artifact.coverage.skippedSourceZones.length)}`,
    `output path: ${outputPath}`,
    ...(options.telemetryPath === undefined
      ? []
      : [`provider telemetry path: ${options.telemetryPath}`]),
    ...(options.policyTracePath === undefined
      ? []
      : [`provider policy trace path: ${options.policyTracePath}`]),
  ].join("\n");
}
