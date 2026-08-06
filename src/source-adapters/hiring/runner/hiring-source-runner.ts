import type { DiscoveryRequestV1, SearchResultsArtifactV2 } from "../../../contracts/index.js";
import { ProviderHttpClient } from "../../../http/provider-http-client.js";
import type { ExtractionConfiguration } from "../../../extraction/config/extraction-config.js";
import type { ExtractedContentArtifactV1 } from "../../../extraction/contracts/extracted-content-v1.js";
import { canonicalDigest } from "../../../extraction/contracts/artifact-identity.js";
import { PublicHttpFetcher } from "../../../extraction/fetch/public-http-fetcher.js";
import {
  NodeExtractionDnsResolver,
  NodeSafePublicConnector,
  PublicUrlSafetyValidator,
  type ExtractionDnsResolver,
  type SafePublicConnector,
} from "../../../extraction/security/index.js";
import type { StructuredContentArtifactV1 } from "../../../extraction/structured/contracts/structured-content-v1.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  JobCollectionArtifactV1Schema,
  SourceAdapterRunTelemetryV1Schema,
  type JobBoardSourceV1,
  type JobCollectionArtifactV1,
  type NormalizedJobV1,
  type SourceAdapterAttemptTelemetryV1,
  type SourceAdapterRunTelemetryV1,
  type SourceTargetPlanArtifactV1,
} from "../../contracts/hiring.js";
import {
  deterministicJobCollectionId,
  deterministicSourceAdapterTelemetryId,
} from "../../contracts/identity.js";
import { validateHiringArtifactSet } from "../../contracts/validators.js";
import { buildHiringSourceTargetPlan } from "../../targeting/hiring-target-planner.js";
import {
  discoverHiringBoards,
  type CareersSourceDiscoveryDependencies,
} from "../discovery/careers-source-discovery.js";
import { deduplicateJobs } from "../deduplication/deduplicate-jobs.js";
import { normalizeHiringJob } from "../normalization/normalize-job.js";
import { AshbyPublicJobsAdapter } from "../providers/ashby/ashby-adapter.js";
import { GenericCareersPageAdapter } from "../providers/generic-careers/generic-careers-adapter.js";
import { GreenhousePublicJobsAdapter } from "../providers/greenhouse/greenhouse-adapter.js";
import { HiringAdapterError } from "../providers/hiring-adapter-error.js";
import { JobPostingJsonLdAdapter } from "../providers/jobposting-jsonld/jobposting-jsonld-adapter.js";
import { LeverPublicJobsAdapter } from "../providers/lever/lever-adapter.js";
import type { HiringProviderAdapter, RawHiringJob } from "../providers/provider-types.js";
import { SmartRecruitersPostingApiAdapter } from "../providers/smartrecruiters/smartrecruiters-adapter.js";
import { WorkablePublicJobsAdapter } from "../providers/workable/workable-adapter.js";
import { analyzeHiringSignals } from "../signals/hiring-signal-analyzer.js";

export interface HiringSourceRunnerDependencies extends CareersSourceDiscoveryDependencies {
  providerHttpClient?: ProviderHttpClient;
  dnsResolver?: ExtractionDnsResolver;
  connector?: SafePublicConnector;
  adapters?: HiringProviderAdapter[];
  now?: () => Date;
}

export interface HiringSourceRunnerResult {
  sourceTargetPlan: SourceTargetPlanArtifactV1;
  jobCollection: JobCollectionArtifactV1;
  hiringSignals: ReturnType<typeof analyzeHiringSignals>;
  telemetry: SourceAdapterRunTelemetryV1;
}

function defaultAdapters(): HiringProviderAdapter[] {
  return [
    new GreenhousePublicJobsAdapter(),
    new AshbyPublicJobsAdapter(),
    new LeverPublicJobsAdapter(),
    new WorkablePublicJobsAdapter(),
    new SmartRecruitersPostingApiAdapter(),
    new JobPostingJsonLdAdapter(),
    new GenericCareersPageAdapter(),
  ];
}

function adapterMap(adapters: HiringProviderAdapter[]): Map<string, HiringProviderAdapter> {
  const result = new Map<string, HiringProviderAdapter>();
  for (const adapter of adapters) {
    if (result.has(adapter.id)) throw new Error(`Duplicate hiring adapter: ${adapter.id}`);
    result.set(adapter.id, adapter);
  }
  return result;
}

function sourceAccessTotals(attempts: SourceAdapterAttemptTelemetryV1[]) {
  const requestsFor = (category: SourceAdapterAttemptTelemetryV1["accessCategory"]) =>
    attempts
      .filter((attempt) => attempt.accessCategory === category)
      .reduce((sum, attempt) => sum + attempt.requests, 0);
  return {
    keylessRequests: requestsFor("keyless_free"),
    authenticatedFreeRequests: requestsFor("authenticated_free"),
    paidRequests: requestsFor("paid"),
  };
}

function buildJobCollection(input: {
  sourceTargetPlan: SourceTargetPlanArtifactV1;
  boards: JobBoardSourceV1[];
  rawJobsByBoard: Array<{ board: JobBoardSourceV1; rawJobs: RawHiringJob[] }>;
  attempts: SourceAdapterAttemptTelemetryV1[];
  configuration: SourceAdapterConfiguration;
  warnings: string[];
}): JobCollectionArtifactV1 {
  const normalized: NormalizedJobV1[] = [];
  let remainingDescriptionCharacters = input.configuration.hiring.totalDescriptionMaximumCharacters;
  let invalidJobsRemoved = 0;
  let rawJobsReceived = 0;
  for (const { board, rawJobs } of input.rawJobsByBoard) {
    rawJobsReceived += rawJobs.length;
    for (const raw of rawJobs) {
      if (normalized.length >= input.configuration.hiring.maximumTotalJobs) break;
      const result = normalizeHiringJob({
        requestId: input.sourceTargetPlan.requestId,
        board,
        raw,
        configuration: input.configuration,
        remainingDescriptionCharacters,
      });
      if (result.job === undefined) {
        invalidJobsRemoved += 1;
        continue;
      }
      remainingDescriptionCharacters -= result.consumedDescriptionCharacters;
      normalized.push(result.job);
    }
  }
  const deduped = deduplicateJobs(normalized);
  const jobs = deduped.jobs.slice(0, input.configuration.hiring.maximumTotalJobs);
  const validatedBoards = input.boards.filter((board) => board.status === "validated");
  const attemptedBoardIds = new Set(
    input.attempts
      .filter(
        (attempt): attempt is typeof attempt & { boardId: string } =>
          attempt.attempted && attempt.boardId !== undefined,
      )
      .map((attempt) => attempt.boardId),
  );
  const failedBoardIds = new Set(
    input.attempts
      .filter(
        (attempt): attempt is typeof attempt & { boardId: string } =>
          ["failed", "manual_required"].includes(attempt.outcome) && attempt.boardId !== undefined,
      )
      .map((attempt) => attempt.boardId),
  );
  const artifactWithoutId: Omit<JobCollectionArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "job_collection.v1",
    requestId: input.sourceTargetPlan.requestId,
    sourceTargetPlanArtifactId: input.sourceTargetPlan.artifactId,
    sourceTargetPlanDigest: canonicalDigest(input.sourceTargetPlan),
    boards: input.boards,
    jobs,
    summary: {
      targetsAttempted: new Set(
        validatedBoards
          .filter((board) => attemptedBoardIds.has(board.boardId))
          .map((board) => board.targetId),
      ).size,
      boardsValidated: validatedBoards.length,
      boardsFailed: failedBoardIds.size,
      rawJobsReceived,
      acceptedJobs: jobs.length,
      duplicateJobsRemoved: deduped.duplicatesRemoved,
      invalidJobsRemoved,
      activeJobs: jobs.length,
      undatedJobs: jobs.filter(
        (job) => job.publishedAt === undefined && job.updatedAt === undefined,
      ).length,
      providersUsed: [...new Set(jobs.map((job) => job.sourceProviderId))].sort(),
      companiesRepresented: new Set(jobs.map((job) => job.targetId)).size,
      departments: [
        ...new Set(
          jobs.map((job) => job.department).filter((value): value is string => value !== undefined),
        ),
      ].sort(),
      locations: [
        ...new Set(jobs.flatMap((job) => job.locations.map((location) => location.rawText))),
      ].sort(),
      workplaceTypes: [...new Set(jobs.map((job) => job.workplaceType))].sort(),
    },
    limitations: [
      "Only current public job postings were collected; candidate, application, employee, recruiter, and private ATS data were not accessed.",
      "Job counts are a current snapshot and do not establish historical hiring growth or decline.",
    ],
    warnings: [
      ...input.warnings,
      ...(normalized.length >= input.configuration.hiring.maximumTotalJobs
        ? ["JOB_COLLECTION_LIMIT_REACHED: the total job limit was reached."]
        : []),
      ...(remainingDescriptionCharacters <= 0
        ? ["The total public-description character budget was exhausted."]
        : []),
    ],
  };
  return JobCollectionArtifactV1Schema.parse({
    ...artifactWithoutId,
    artifactId: deterministicJobCollectionId(artifactWithoutId),
  });
}

export async function runSelectedHiringSourceAdapters(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  extractedContent?: ExtractedContentArtifactV1;
  structuredContent?: StructuredContentArtifactV1;
  sourceConfiguration: SourceAdapterConfiguration;
  extractionConfiguration: ExtractionConfiguration;
  providerPolicy?: "free_only" | "balanced" | "paid_deep";
  dependencies?: HiringSourceRunnerDependencies;
  signal?: AbortSignal;
}): Promise<HiringSourceRunnerResult> {
  if (
    input.sourceConfiguration.mode !== "selected_sources" ||
    !input.sourceConfiguration.sourceFamilies.includes("hiring")
  ) {
    throw new Error(
      "SOURCE_ADAPTER_MODE_INVALID: hiring source adapters require selected_sources and the hiring family.",
    );
  }
  const dependencies = input.dependencies ?? {};
  const now = dependencies.now ?? (() => new Date());
  const startedAt = now();
  const sourceTargetPlan = buildHiringSourceTargetPlan({
    request: input.request,
    searchResults: input.searchResults,
    ...(input.extractedContent === undefined ? {} : { extractedContent: input.extractedContent }),
    ...(input.structuredContent === undefined
      ? {}
      : { structuredContent: input.structuredContent }),
    configuration: input.sourceConfiguration,
  });

  const dnsResolver = dependencies.dnsResolver ?? new NodeExtractionDnsResolver();
  const validator = new PublicUrlSafetyValidator(dnsResolver);
  const connector = dependencies.connector ?? new NodeSafePublicConnector();
  const fetcher = new PublicHttpFetcher(input.extractionConfiguration, validator, connector, now);
  const discovery = await discoverHiringBoards({
    sourceTargetPlan,
    ...(input.extractedContent === undefined ? {} : { extractedContent: input.extractedContent }),
    ...(input.structuredContent === undefined
      ? {}
      : { structuredContent: input.structuredContent }),
    configuration: input.sourceConfiguration,
    dependencies: {
      fetchPage:
        dependencies.fetchPage ?? (async (url, signal) => await fetcher.fetch(url, signal)),
      ...(dependencies.search === undefined ? {} : { search: dependencies.search }),
    },
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });

  const client =
    dependencies.providerHttpClient ??
    new ProviderHttpClient({
      timeoutMs: input.sourceConfiguration.hiring.providerTimeoutMs,
      maxAttempts: 2,
      concurrency: input.sourceConfiguration.hiring.maximumConcurrency,
    });
  const adapters = adapterMap(dependencies.adapters ?? defaultAdapters());
  const attempts: SourceAdapterAttemptTelemetryV1[] = [];
  const rawJobsByBoard: Array<{ board: JobBoardSourceV1; rawJobs: RawHiringJob[] }> = [];
  const warnings = [...discovery.warnings];

  for (const board of discovery.boards) {
    const adapter = adapters.get(board.providerId);
    if (board.status !== "validated") {
      attempts.push({
        targetId: board.targetId,
        boardId: board.boardId,
        adapterId: board.providerId,
        accessCategory: board.accessCategory,
        attempted: false,
        skippedReason: "ATS_BOARD_RELATIONSHIP_UNVERIFIED",
        requests: 0,
        pages: 0,
        durationMs: 0,
        rawItems: 0,
        acceptedItems: 0,
        duplicateItems: 0,
        invalidItems: 0,
        outcome: "manual_required",
        safeFailureCode: "ATS_BOARD_RELATIONSHIP_UNVERIFIED",
        safeFailureMessage:
          "The public board relationship did not pass the strong-evidence threshold.",
      });
      continue;
    }
    if (adapter === undefined) {
      attempts.push({
        targetId: board.targetId,
        boardId: board.boardId,
        adapterId: board.providerId,
        accessCategory: board.accessCategory,
        attempted: false,
        skippedReason: "SOURCE_ADAPTER_NOT_REGISTERED",
        requests: 0,
        pages: 0,
        durationMs: 0,
        rawItems: 0,
        acceptedItems: 0,
        duplicateItems: 0,
        invalidItems: 0,
        outcome: "manual_required",
        safeFailureCode: "SOURCE_ADAPTER_NOT_REGISTERED",
        safeFailureMessage: "No executable adapter was registered for the validated board.",
      });
      continue;
    }
    if (board.accessCategory === "paid" && input.providerPolicy === "free_only") {
      attempts.push({
        targetId: board.targetId,
        boardId: board.boardId,
        adapterId: board.providerId,
        accessCategory: board.accessCategory,
        attempted: false,
        skippedReason: "PAID_PROVIDER_BLOCKED_BY_POLICY",
        requests: 0,
        pages: 0,
        durationMs: 0,
        rawItems: 0,
        acceptedItems: 0,
        duplicateItems: 0,
        invalidItems: 0,
        outcome: "blocked_by_policy",
        safeFailureCode: "PAID_PROVIDER_BLOCKED_BY_POLICY",
        safeFailureMessage: "Paid source adapters are blocked under free_only.",
      });
      continue;
    }
    const attemptStarted = Date.now();
    try {
      const result = await adapter.retrieve({
        board,
        configuration: input.sourceConfiguration,
        client,
        ...(input.extractedContent === undefined
          ? {}
          : { extractedContent: input.extractedContent }),
        ...(input.structuredContent === undefined
          ? {}
          : { structuredContent: input.structuredContent }),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        now,
      });
      rawJobsByBoard.push({ board, rawJobs: result.rawJobs });
      attempts.push({
        targetId: board.targetId,
        boardId: board.boardId,
        adapterId: board.providerId,
        accessCategory: board.accessCategory,
        attempted: true,
        requests: result.requests,
        pages: result.pages,
        durationMs: result.durationMs,
        rawItems: result.rawJobs.length,
        acceptedItems: result.rawJobs.length,
        duplicateItems: 0,
        invalidItems: 0,
        outcome: result.outcome,
      });
      warnings.push(...result.warnings);
    } catch (error) {
      const safe =
        error instanceof HiringAdapterError
          ? error
          : new HiringAdapterError(
              "HIRING_ADAPTER_FAILED",
              "The hiring source adapter failed.",
              board.providerId,
            );
      attempts.push({
        targetId: board.targetId,
        boardId: board.boardId,
        adapterId: board.providerId,
        accessCategory: board.accessCategory,
        attempted: true,
        requests: 1,
        pages: 0,
        durationMs: Math.max(0, Date.now() - attemptStarted),
        rawItems: 0,
        acceptedItems: 0,
        duplicateItems: 0,
        invalidItems: 0,
        outcome: "failed",
        safeFailureCode: safe.code,
        safeFailureMessage: safe.message,
      });
      warnings.push(`${safe.code}: ${safe.message}`);
    }
  }

  const jobCollection = buildJobCollection({
    sourceTargetPlan,
    boards: discovery.boards,
    rawJobsByBoard,
    attempts,
    configuration: input.sourceConfiguration,
    warnings,
  });
  const acceptedByBoard = new Map<string, number>();
  for (const job of jobCollection.jobs) {
    acceptedByBoard.set(job.boardId, (acceptedByBoard.get(job.boardId) ?? 0) + 1);
  }
  for (const attempt of attempts) {
    attempt.acceptedItems =
      attempt.boardId === undefined ? 0 : (acceptedByBoard.get(attempt.boardId) ?? 0);
    attempt.duplicateItems = 0;
    attempt.invalidItems = 0;
  }
  const accountingAttempt = attempts.find((attempt) => attempt.attempted);
  if (accountingAttempt !== undefined) {
    accountingAttempt.duplicateItems = jobCollection.summary.duplicateJobsRemoved;
    accountingAttempt.invalidItems = jobCollection.summary.invalidJobsRemoved;
  }

  const hiringSignals = analyzeHiringSignals({
    request: input.request,
    jobCollection,
    observedAt: now().toISOString(),
  });
  const completedAt = now();
  const sourceTotals = sourceAccessTotals(attempts);
  const requestAttempts = attempts.reduce((sum, attempt) => sum + attempt.requests, 0);
  const telemetryWithoutId: Omit<SourceAdapterRunTelemetryV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "source_adapter_run_telemetry.v1",
    requestId: sourceTargetPlan.requestId,
    sourceFamily: "hiring",
    sourceTargetPlanArtifactId: sourceTargetPlan.artifactId,
    jobCollectionArtifactId: jobCollection.artifactId,
    hiringSignalsArtifactId: hiringSignals.artifactId,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalRuntimeMs: Math.max(0, completedAt.getTime() - startedAt.getTime()),
    attempts,
    totals: {
      targetsAttempted: new Set(
        attempts.filter((attempt) => attempt.attempted).map((attempt) => attempt.targetId),
      ).size,
      boardsAttempted: new Set(
        attempts
          .filter(
            (attempt): attempt is typeof attempt & { boardId: string } =>
              attempt.attempted && attempt.boardId !== undefined,
          )
          .map((attempt) => attempt.boardId),
      ).size,
      requestsAttempted: requestAttempts,
      requestsSuccessful: attempts
        .filter((attempt) => ["success", "partial", "zero_results"].includes(attempt.outcome))
        .reduce((sum, attempt) => sum + attempt.requests, 0),
      requestsFailed: attempts
        .filter((attempt) => attempt.outcome === "failed")
        .reduce((sum, attempt) => sum + attempt.requests, 0),
      rawJobs: attempts.reduce((sum, attempt) => sum + attempt.rawItems, 0),
      acceptedJobs: jobCollection.summary.acceptedJobs,
      duplicateJobs: jobCollection.summary.duplicateJobsRemoved,
      invalidJobs: jobCollection.summary.invalidJobsRemoved,
      ...sourceTotals,
      signalsGenerated: hiringSignals.summary.signalsGenerated,
    },
    warnings: [...new Set(warnings)],
  };
  const telemetry = SourceAdapterRunTelemetryV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicSourceAdapterTelemetryId(telemetryWithoutId),
  });

  const failedAttempts = attempts.filter((attempt) => attempt.outcome === "failed").length;
  if (attempts.length > 0 && failedAttempts === attempts.length) {
    throw new Error("HIRING_ALL_SOURCES_FAILED: all validated public hiring sources failed.");
  }

  validateHiringArtifactSet({
    searchResults: input.searchResults,
    ...(input.extractedContent === undefined ? {} : { extractedContent: input.extractedContent }),
    ...(input.structuredContent === undefined
      ? {}
      : { structuredContent: input.structuredContent }),
    sourceTargetPlan,
    jobCollection,
    hiringSignals,
    telemetry,
    ...(input.providerPolicy === undefined ? {} : { providerPolicy: input.providerPolicy }),
  });
  return { sourceTargetPlan, jobCollection, hiringSignals, telemetry };
}
