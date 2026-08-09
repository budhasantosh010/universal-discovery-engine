import type { LiveProviderPolicy, ProviderRuntimeMode } from "../config/index.js";
import type { ExtractionMode, StructuredContentMode } from "../extraction/index.js";
import type { DiscoveryRunResult } from "../runner/index.js";
import type { SourceAdapterMode } from "../source-adapters/config/source-adapter-config.js";

export function formatDiscoverySummary(
  result: DiscoveryRunResult,
  outputPath: string,
  options: {
    providerMode?: ProviderRuntimeMode;
    providerPolicy?: LiveProviderPolicy;
    telemetryPath?: string;
    policyTracePath?: string;
    extractionMode?: ExtractionMode;
    frontierPath?: string;
    extractedContentPath?: string;
    extractionTelemetryPath?: string;
    structuredContentMode?: StructuredContentMode;
    structuredContentPath?: string;
    contentParseTelemetryPath?: string;
    sourceAdapterMode?: SourceAdapterMode;
    sourceTargetPlanPath?: string;
    jobCollectionPath?: string;
    hiringSignalsPath?: string;
    sourceAdapterTelemetryPath?: string;
    developerSourcePlanPath?: string;
    developerRepositoryCollectionPath?: string;
    developerThreadManifestPath?: string;
    developerThreadMetadataPath?: string;
    developerCommentManifestPath?: string;
    developerCommentMetadataPath?: string;
    developerSignalsPath?: string;
    developerSourceTelemetryPath?: string;
    videoSourcePlanPath?: string;
    videoCollectionPath?: string;
    transcriptManifestPath?: string;
    videoCommentManifestPath?: string;
    videoSignalsPath?: string;
    videoSourceTelemetryPath?: string;
    specializedSourceContextPath?: string;
    specializedSourceCandidatesPath?: string;
    specializedSourcePlanPath?: string;
    specializedFindingsPath?: string;
    specializedSignalsPath?: string;
    specializedSourceTelemetryPath?: string;
  } = {},
): string {
  const artifact = result.artifact;
  return [
    `request ID: ${artifact.requestId}`,
    `goal: ${artifact.discoveryGoal}`,
    `provider mode: ${options.providerMode ?? "fixture_only"}`,
    `provider policy: ${options.providerPolicy ?? "free_only"}`,
    `extraction mode: ${options.extractionMode ?? "none"}`,
    `structured content mode: ${options.structuredContentMode ?? "none"}`,
    `source adapter mode: ${options.sourceAdapterMode ?? "none"}`,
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
    ...(options.frontierPath === undefined ? [] : [`crawl frontier path: ${options.frontierPath}`]),
    ...(options.extractedContentPath === undefined
      ? []
      : [`extracted content path: ${options.extractedContentPath}`]),
    ...(options.extractionTelemetryPath === undefined
      ? []
      : [`extraction telemetry path: ${options.extractionTelemetryPath}`]),
    ...(options.structuredContentPath === undefined
      ? []
      : [`structured content path: ${options.structuredContentPath}`]),
    ...(options.contentParseTelemetryPath === undefined
      ? []
      : [`content parse telemetry path: ${options.contentParseTelemetryPath}`]),
    ...(options.sourceTargetPlanPath === undefined
      ? []
      : [`source target plan path: ${options.sourceTargetPlanPath}`]),
    ...(options.jobCollectionPath === undefined
      ? []
      : [`job collection path: ${options.jobCollectionPath}`]),
    ...(options.hiringSignalsPath === undefined
      ? []
      : [`hiring signals path: ${options.hiringSignalsPath}`]),
    ...(options.sourceAdapterTelemetryPath === undefined
      ? []
      : [`source adapter telemetry path: ${options.sourceAdapterTelemetryPath}`]),
    ...(options.developerSourcePlanPath === undefined
      ? []
      : [`developer source plan path: ${options.developerSourcePlanPath}`]),
    ...(options.developerRepositoryCollectionPath === undefined
      ? []
      : [`developer repository collection path: ${options.developerRepositoryCollectionPath}`]),
    ...(options.developerThreadManifestPath === undefined
      ? []
      : [`developer thread manifest path: ${options.developerThreadManifestPath}`]),
    ...(options.developerThreadMetadataPath === undefined
      ? []
      : [`developer thread metadata path: ${options.developerThreadMetadataPath}`]),
    ...(options.developerCommentManifestPath === undefined
      ? []
      : [`developer comment manifest path: ${options.developerCommentManifestPath}`]),
    ...(options.developerCommentMetadataPath === undefined
      ? []
      : [`developer comment metadata path: ${options.developerCommentMetadataPath}`]),
    ...(options.developerSignalsPath === undefined
      ? []
      : [`developer signals path: ${options.developerSignalsPath}`]),
    ...(options.developerSourceTelemetryPath === undefined
      ? []
      : [`developer source telemetry path: ${options.developerSourceTelemetryPath}`]),
    ...(options.videoSourcePlanPath === undefined
      ? []
      : [`video source plan path: ${options.videoSourcePlanPath}`]),
    ...(options.videoCollectionPath === undefined
      ? []
      : [`video collection path: ${options.videoCollectionPath}`]),
    ...(options.transcriptManifestPath === undefined
      ? []
      : [`transcript manifest path: ${options.transcriptManifestPath}`]),
    ...(options.videoCommentManifestPath === undefined
      ? []
      : [`video comment manifest path: ${options.videoCommentManifestPath}`]),
    ...(options.videoSignalsPath === undefined
      ? []
      : [`video signals path: ${options.videoSignalsPath}`]),
    ...(options.videoSourceTelemetryPath === undefined
      ? []
      : [`video source telemetry path: ${options.videoSourceTelemetryPath}`]),
    ...(options.specializedSourceContextPath === undefined
      ? []
      : [`specialized source context path: ${options.specializedSourceContextPath}`]),
    ...(options.specializedSourceCandidatesPath === undefined
      ? []
      : [`specialized source candidates path: ${options.specializedSourceCandidatesPath}`]),
    ...(options.specializedSourcePlanPath === undefined
      ? []
      : [`specialized source plan path: ${options.specializedSourcePlanPath}`]),
    ...(options.specializedFindingsPath === undefined
      ? []
      : [`specialized findings path: ${options.specializedFindingsPath}`]),
    ...(options.specializedSignalsPath === undefined
      ? []
      : [`specialized signals path: ${options.specializedSignalsPath}`]),
    ...(options.specializedSourceTelemetryPath === undefined
      ? []
      : [`specialized source telemetry path: ${options.specializedSourceTelemetryPath}`]),
  ].join("\n");
}
