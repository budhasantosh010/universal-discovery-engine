import {
  canonicalDigest,
  deterministicArtifactId,
  sha256Hex,
} from "../../extraction/contracts/artifact-identity.js";
import type {
  HiringSignalsArtifactV1,
  JobCollectionArtifactV1,
  SourceAdapterRunTelemetryV1,
  SourceTargetPlanArtifactV1,
} from "./hiring.js";

function withoutArtifactId<T extends { artifactId: string }>(value: T): Omit<T, "artifactId"> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "artifactId")) as Omit<
    T,
    "artifactId"
  >;
}

export function sourceTargetPlanDigest(artifact: SourceTargetPlanArtifactV1): string {
  return canonicalDigest(artifact);
}

export function deterministicSourceTargetPlanId(
  artifact: Omit<SourceTargetPlanArtifactV1, "artifactId">,
): string {
  return deterministicArtifactId(artifact.requestId, artifact.artifactKind, artifact);
}

export function deterministicJobCollectionId(
  artifact: Omit<JobCollectionArtifactV1, "artifactId">,
): string {
  return deterministicArtifactId(artifact.requestId, artifact.artifactKind, artifact);
}

export function deterministicHiringSignalsId(
  artifact: Omit<HiringSignalsArtifactV1, "artifactId">,
): string {
  return deterministicArtifactId(artifact.requestId, artifact.artifactKind, artifact);
}

export function deterministicSourceAdapterTelemetryId(
  artifact: Omit<SourceAdapterRunTelemetryV1, "artifactId">,
): string {
  return deterministicArtifactId(artifact.requestId, artifact.artifactKind, artifact);
}

export function deterministicHiringTargetId(input: {
  requestId: string;
  companyName: string;
  companyDomain?: string;
}): string {
  return `hiring_target_${sha256Hex(
    [
      input.requestId,
      input.companyName.trim().toLowerCase(),
      input.companyDomain?.trim().toLowerCase() ?? "",
    ].join("\n"),
  )}`;
}

export function deterministicJobBoardId(input: {
  requestId: string;
  targetId: string;
  providerId: string;
  publicBoardUrl: string;
}): string {
  return `job_board_${sha256Hex(
    [input.requestId, input.targetId, input.providerId, input.publicBoardUrl].join("\n"),
  )}`;
}

export function deterministicJobId(input: {
  requestId: string;
  boardId: string;
  sourceNativeId?: string;
  canonicalJobUrl: string;
}): string {
  return `job_${sha256Hex(
    [input.requestId, input.boardId, input.sourceNativeId ?? "", input.canonicalJobUrl].join("\n"),
  )}`;
}

export function deterministicHiringSignalId(input: {
  requestId: string;
  targetId: string;
  type: string;
  ruleId: string;
  supportingJobIds: string[];
}): string {
  return `hiring_signal_${sha256Hex(
    [
      input.requestId,
      input.targetId,
      input.type,
      input.ruleId,
      [...input.supportingJobIds].sort().join(","),
    ].join("\n"),
  )}`;
}

export function validateDeterministicHiringArtifactIds(input: {
  sourceTargetPlan: SourceTargetPlanArtifactV1;
  jobCollection: JobCollectionArtifactV1;
  hiringSignals: HiringSignalsArtifactV1;
  telemetry: SourceAdapterRunTelemetryV1;
}): void {
  if (
    input.sourceTargetPlan.artifactId !==
    deterministicSourceTargetPlanId(withoutArtifactId(input.sourceTargetPlan))
  ) {
    throw new Error("SOURCE_TARGET_PLAN_INVALID: deterministic artifact ID mismatch.");
  }
  if (
    input.jobCollection.artifactId !==
    deterministicJobCollectionId(withoutArtifactId(input.jobCollection))
  ) {
    throw new Error("JOB_COLLECTION_INVALID: deterministic artifact ID mismatch.");
  }
  if (
    input.hiringSignals.artifactId !==
    deterministicHiringSignalsId(withoutArtifactId(input.hiringSignals))
  ) {
    throw new Error("HIRING_SIGNALS_INVALID: deterministic artifact ID mismatch.");
  }
  if (
    input.telemetry.artifactId !==
    deterministicSourceAdapterTelemetryId(withoutArtifactId(input.telemetry))
  ) {
    throw new Error("SOURCE_ADAPTER_TELEMETRY_INVALID: deterministic artifact ID mismatch.");
  }
}
