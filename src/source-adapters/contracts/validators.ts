import { isIP } from "node:net";
import type { SearchResultsArtifactV2 } from "../../contracts/index.js";
import { canonicalDigest } from "../../extraction/contracts/artifact-identity.js";
import type { ExtractedContentArtifactV1 } from "../../extraction/contracts/extracted-content-v1.js";
import type { StructuredContentArtifactV1 } from "../../extraction/structured/contracts/structured-content-v1.js";
import {
  canonicalizePublicUrl,
  hostnameIsBlocked,
} from "../../extraction/security/url-canonicalizer.js";
import { SourceAdapterRegistry } from "../registry/source-adapter-registry.js";
import {
  HiringSignalsArtifactV1Schema,
  JobCollectionArtifactV1Schema,
  SourceAdapterRunTelemetryV1Schema,
  SourceTargetPlanArtifactV1Schema,
  type HiringSignalsArtifactV1,
  type JobCollectionArtifactV1,
  type SourceAdapterRunTelemetryV1,
  type SourceTargetPlanArtifactV1,
} from "./hiring.js";
import { validateDeterministicHiringArtifactIds } from "./identity.js";

const FORBIDDEN_KEYS = new Set([
  "candidate",
  "candidateid",
  "candidateemail",
  "applicant",
  "resume",
  "applicationpayload",
  "rawhtml",
  "requestheaders",
  "responseheaders",
  "cookies",
  "authorization",
  "environment",
  "apikey",
  "secret",
]);

function scanForbidden(value: unknown, path: string[] = []): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanForbidden(entry, [...path, String(index)]));
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.replace(/[_-]/gu, "").toLowerCase();
    if (FORBIDDEN_KEYS.has(normalized)) {
      throw new Error(`HIRING_PRIVATE_DATA_REJECTED: forbidden field ${[...path, key].join(".")}.`);
    }
    scanForbidden(child, [...path, key]);
  }
}

function literalIpIsPrivate(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  const version = isIP(normalized);
  if (version === 4) {
    const octets = normalized.split(".").map(Number);
    const [a = 0, b = 0] = octets;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (version === 6) {
    if (normalized === "::" || normalized === "::1") return true;
    if (/^(?:fc|fd)/u.test(normalized)) return true;
    if (/^fe[89ab]/u.test(normalized)) return true;
    if (/^ff/u.test(normalized)) return true;
    if (normalized.startsWith("2001:db8:")) return true;
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      return isIP(mapped) === 4 && literalIpIsPrivate(mapped);
    }
  }
  return false;
}

function assertPublicUrl(value: string, code: string): void {
  const canonical = canonicalizePublicUrl(value);
  const hostname = new URL(canonical).hostname;
  if (hostnameIsBlocked(hostname) || literalIpIsPrivate(hostname)) {
    throw new Error(`${code}: private or local URL rejected.`);
  }
}

export interface HiringArtifactSetInput {
  searchResults: SearchResultsArtifactV2;
  extractedContent?: ExtractedContentArtifactV1;
  structuredContent?: StructuredContentArtifactV1;
  sourceTargetPlan: unknown;
  jobCollection: unknown;
  hiringSignals: unknown;
  telemetry: unknown;
  providerPolicy?: "free_only" | "balanced" | "paid_deep";
}

export interface ValidatedHiringArtifactSet {
  sourceTargetPlan: SourceTargetPlanArtifactV1;
  jobCollection: JobCollectionArtifactV1;
  hiringSignals: HiringSignalsArtifactV1;
  telemetry: SourceAdapterRunTelemetryV1;
}

export function validateHiringArtifactSet(
  input: HiringArtifactSetInput,
): ValidatedHiringArtifactSet {
  scanForbidden(input.sourceTargetPlan);
  scanForbidden(input.jobCollection);
  scanForbidden(input.hiringSignals);
  scanForbidden(input.telemetry);

  const sourceTargetPlan = SourceTargetPlanArtifactV1Schema.parse(input.sourceTargetPlan);
  const jobCollection = JobCollectionArtifactV1Schema.parse(input.jobCollection);
  const hiringSignals = HiringSignalsArtifactV1Schema.parse(input.hiringSignals);
  const telemetry = SourceAdapterRunTelemetryV1Schema.parse(input.telemetry);

  const requestId = input.searchResults.requestId;
  if (
    [
      sourceTargetPlan.requestId,
      jobCollection.requestId,
      hiringSignals.requestId,
      telemetry.requestId,
    ].some((value) => value !== requestId)
  ) {
    throw new Error("SOURCE_TARGET_PLAN_MISMATCH: request IDs do not agree.");
  }
  if (sourceTargetPlan.searchResultsDigest !== canonicalDigest(input.searchResults)) {
    throw new Error("SOURCE_TARGET_PLAN_MISMATCH: search-results digest does not agree.");
  }
  if (sourceTargetPlan.structuredContentArtifactId !== undefined) {
    if (input.structuredContent === undefined) {
      throw new Error("SOURCE_TARGET_PLAN_MISMATCH: structured content reference is missing.");
    }
    if (
      sourceTargetPlan.structuredContentArtifactId !== input.structuredContent.artifactId ||
      sourceTargetPlan.structuredContentDigest !== canonicalDigest(input.structuredContent)
    ) {
      throw new Error("SOURCE_TARGET_PLAN_MISMATCH: structured content reference does not agree.");
    }
  }
  if (
    jobCollection.sourceTargetPlanArtifactId !== sourceTargetPlan.artifactId ||
    jobCollection.sourceTargetPlanDigest !== canonicalDigest(sourceTargetPlan)
  ) {
    throw new Error("JOB_COLLECTION_MISMATCH: source target plan reference does not agree.");
  }
  const searchIds = new Set(input.searchResults.results.map((result) => result.id));
  const extractionIds = new Set(
    (input.extractedContent?.items ?? []).map((item) => item.extractionItemId),
  );
  const structuredIds = new Set(
    (input.structuredContent?.items ?? []).map((item) => item.structuredContentItemId),
  );
  const targets = new Map(sourceTargetPlan.targets.map((target) => [target.targetId, target]));
  for (const target of sourceTargetPlan.targets) {
    target.candidateCareersUrls.forEach((url) =>
      assertPublicUrl(url, "SOURCE_TARGET_PLAN_INVALID"),
    );
    target.candidateBoardUrls.forEach((url) => assertPublicUrl(url, "SOURCE_TARGET_PLAN_INVALID"));
    if (target.officialWebsiteUrlHint !== undefined)
      assertPublicUrl(target.officialWebsiteUrlHint, "SOURCE_TARGET_PLAN_INVALID");
    for (const reference of target.evidenceReferences) {
      const exists =
        reference.artifactKind === "search_results.v2"
          ? searchIds.has(reference.itemId)
          : reference.artifactKind === "extracted_content.v1"
            ? extractionIds.has(reference.itemId)
            : structuredIds.has(reference.itemId);
      if (!exists)
        throw new Error("HIRING_ORPHAN_REFERENCE: target evidence reference does not exist.");
    }
  }

  const registry = new SourceAdapterRegistry();
  const boards = new Map(jobCollection.boards.map((board) => [board.boardId, board]));
  for (const board of jobCollection.boards) {
    if (!targets.has(board.targetId))
      throw new Error("HIRING_ORPHAN_REFERENCE: board target does not exist.");
    assertPublicUrl(board.publicBoardUrl, "JOB_COLLECTION_INVALID");
    if (board.officialCareersPageUrl !== undefined)
      assertPublicUrl(board.officialCareersPageUrl, "JOB_COLLECTION_INVALID");
    const capability = registry.get(board.providerId);
    if (capability === undefined || capability.accessCategory !== board.accessCategory) {
      throw new Error(
        "JOB_COLLECTION_INVALID: provider access category does not match the registry.",
      );
    }
  }

  const jobs = new Map(jobCollection.jobs.map((job) => [job.jobId, job]));
  for (const job of jobCollection.jobs) {
    const board = boards.get(job.boardId);
    if (
      board === undefined ||
      board.targetId !== job.targetId ||
      board.providerId !== job.sourceProviderId
    ) {
      throw new Error("HIRING_ORPHAN_REFERENCE: job board/provider relationship is invalid.");
    }
    assertPublicUrl(job.jobUrl, "JOB_COLLECTION_INVALID");
    if (job.applicationUrl !== undefined)
      assertPublicUrl(job.applicationUrl, "JOB_COLLECTION_INVALID");
    if (!targets.has(job.targetId))
      throw new Error("HIRING_ORPHAN_REFERENCE: job target does not exist.");
  }

  if (
    hiringSignals.jobCollectionArtifactId !== jobCollection.artifactId ||
    hiringSignals.jobCollectionDigest !== canonicalDigest(jobCollection)
  ) {
    throw new Error("HIRING_SIGNALS_MISMATCH: job collection reference does not agree.");
  }

  for (const company of hiringSignals.companies) {
    if (!targets.has(company.targetId))
      throw new Error("HIRING_ORPHAN_REFERENCE: company summary target does not exist.");
  }
  for (const signal of hiringSignals.signals) {
    if (!targets.has(signal.targetId))
      throw new Error("HIRING_ORPHAN_REFERENCE: hiring signal target does not exist.");
    const supportingBoards = new Set<string>();
    for (const jobId of signal.supportingJobIds) {
      const job = jobs.get(jobId);
      if (job === undefined)
        throw new Error("HIRING_SIGNAL_REFERENCE_INVALID: supporting job does not exist.");
      if (job.targetId !== signal.targetId)
        throw new Error(
          "HIRING_SIGNAL_REFERENCE_INVALID: supporting job belongs to another target.",
        );
      supportingBoards.add(job.boardId);
    }
    if (signal.independentBoardCount !== supportingBoards.size) {
      throw new Error("HIRING_SIGNAL_REFERENCE_INVALID: independent board count does not agree.");
    }
  }

  if (
    telemetry.sourceTargetPlanArtifactId !== sourceTargetPlan.artifactId ||
    telemetry.jobCollectionArtifactId !== jobCollection.artifactId ||
    telemetry.hiringSignalsArtifactId !== hiringSignals.artifactId
  ) {
    throw new Error("SOURCE_ADAPTER_TELEMETRY_MISMATCH: artifact references do not agree.");
  }

  if (telemetry.totals.signalsGenerated !== hiringSignals.signals.length) {
    throw new Error("SOURCE_ADAPTER_TELEMETRY_MISMATCH: signal total does not agree.");
  }
  if (telemetry.totals.acceptedJobs !== jobCollection.summary.acceptedJobs) {
    throw new Error("SOURCE_ADAPTER_TELEMETRY_MISMATCH: accepted job total does not agree.");
  }
  if (input.providerPolicy === "free_only" && telemetry.totals.paidRequests !== 0) {
    throw new Error(
      "SOURCE_ADAPTER_TELEMETRY_INVALID: paid requests are forbidden under free_only.",
    );
  }

  validateDeterministicHiringArtifactIds({
    sourceTargetPlan,
    jobCollection,
    hiringSignals,
    telemetry,
  });
  return { sourceTargetPlan, jobCollection, hiringSignals, telemetry };
}

export { scanForbidden as assertNoForbiddenHiringFields };
