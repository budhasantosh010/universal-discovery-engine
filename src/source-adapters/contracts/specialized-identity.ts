import {
  canonicalDigest,
  deterministicArtifactId,
  sha256Hex,
} from "../../extraction/contracts/artifact-identity.js";
import type {
  SpecializedFindingsArtifactV1,
  SpecializedSignalsArtifactV1,
  SpecializedSourceCandidateCollectionArtifactV1,
  SpecializedSourceContextArtifactV1,
  SpecializedSourcePlanArtifactV1,
  SpecializedSourceRunTelemetryArtifactV1,
} from "./specialized.js";

function deterministicId<T extends { requestId: string; artifactKind: string }>(
  artifact: Omit<T, "artifactId">,
): string {
  return deterministicArtifactId(artifact.requestId, artifact.artifactKind, artifact);
}

export const specializedArtifactDigest = canonicalDigest;
export const deterministicSpecializedContextId = (
  artifact: Omit<SpecializedSourceContextArtifactV1, "artifactId">,
): string => deterministicId(artifact);
export const deterministicSpecializedPlanId = (
  artifact: Omit<SpecializedSourcePlanArtifactV1, "artifactId">,
): string => deterministicId(artifact);
export const deterministicSpecializedCandidatesId = (
  artifact: Omit<SpecializedSourceCandidateCollectionArtifactV1, "artifactId">,
): string => deterministicId(artifact);
export const deterministicSpecializedFindingsId = (
  artifact: Omit<SpecializedFindingsArtifactV1, "artifactId">,
): string => deterministicId(artifact);
export const deterministicSpecializedSignalsId = (
  artifact: Omit<SpecializedSignalsArtifactV1, "artifactId">,
): string => deterministicId(artifact);
export const deterministicSpecializedTelemetryId = (
  artifact: Omit<SpecializedSourceRunTelemetryArtifactV1, "artifactId">,
): string => deterministicId(artifact);

export function deterministicSpecializedDiscoveryQueryId(input: {
  requestId: string;
  signalType: string;
  query: string;
}): string {
  return `specialized_query_${sha256Hex([input.requestId, input.signalType, input.query.trim().toLowerCase()].join("\n"))}`;
}

export function deterministicSpecializedCandidateId(input: {
  requestId: string;
  domain: string;
}): string {
  return `specialized_candidate_${sha256Hex([input.requestId, input.domain.trim().toLowerCase()].join("\n"))}`;
}

export function deterministicSpecializedSelectionId(input: {
  requestId: string;
  sourceId?: string;
  candidateId?: string;
  domain: string;
}): string {
  return `specialized_selection_${sha256Hex([input.requestId, input.sourceId ?? "", input.candidateId ?? "", input.domain.trim().toLowerCase()].join("\n"))}`;
}

export function deterministicSpecializedFindingId(input: {
  requestId: string;
  sourceDomain: string;
  sourceNativeId?: string;
  url: string;
  title: string;
}): string {
  return `specialized_finding_${sha256Hex([input.requestId, input.sourceDomain.trim().toLowerCase(), input.sourceNativeId ?? "", input.url, input.title.trim().toLowerCase()].join("\n"))}`;
}

export function deterministicSpecializedSignalId(input: {
  requestId: string;
  type: string;
  ruleId: string;
  findingIds: string[];
}): string {
  return `specialized_signal_${sha256Hex([input.requestId, input.type, input.ruleId, [...new Set(input.findingIds)].sort().join(",")].join("\n"))}`;
}
