import { dirname, join, resolve } from "node:path";
import {
  parseLiveProviderConfiguration,
  publicConfigurationFingerprint,
  type LiveProviderPolicy,
  type ProviderRuntimeMode,
} from "../config/index.js";
import {
  DiscoveryRequestV1Schema,
  ProviderPolicyTraceV1Schema,
  SearchExecutionPlanV1Schema,
  type DiscoveryRequestV1,
  type ProviderPolicyAttemptV1,
  type ProviderPolicyQueryTraceV1,
} from "../contracts/index.js";
import {
  parseExtractionConfiguration,
  parseStructuredContentConfiguration,
  runSelectedPublicPageExtraction,
  runSelectedStructuredContentParsing,
  type ExtractionMode,
  type ExtractionRunnerDependencies,
  type StructuredContentMode,
  type StructuredContentRunnerDependencies,
} from "../extraction/index.js";
import {
  executeSearchPlan,
  LiveProviderRunTelemetryV1Schema,
  summarizeLiveProviderUsage,
} from "../execution/index.js";
import { normalizeResult } from "../normalization/index.js";
import {
  assertProviderAllowedByPolicy,
  executePolicyRoute,
  routeProviders,
} from "../providers/index.js";
import {
  createDefaultFixtureContext,
  createLiveDiscoveryContext,
  runDiscovery,
} from "../runner/index.js";
import {
  createSpecializedPublicFetcher,
  parseSourceAdapterConfiguration,
  runSelectedCommunitySourceAdapters,
  runSelectedDeveloperSourceAdapters,
  runSelectedHiringSourceAdapters,
  runSelectedSpecializedSourceAdapters,
  runSelectedVideoSourceAdapters,
  type CommunitySourceRunnerDependencies,
  type DeveloperSourceRunnerDependencies,
  type ExecutableSourceFamily,
  type GitHubDepth,
  type HiringSourceRunnerDependencies,
  type RedditDepth,
  type SpecializedSourceRunnerDependencies,
  type VideoDepth,
  type VideoSourceRunnerDependencies,
  type SourceAdapterMode,
} from "../source-adapters/index.js";
import { sha256Hex } from "../extraction/contracts/artifact-identity.js";
import { readRequestFile } from "./read-request.js";
import { writeArtifactAtomically } from "./write-artifact.js";
import { writeJsonAtomically } from "./write-json-atomically.js";

function defaultOutputPath(inputPath: string): string {
  const filename =
    inputPath
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/\.json$/i, "") ?? "discovery";
  return resolve("outputs", `${filename}.search-results.v2.json`);
}

export function telemetryOutputPath(outputPath: string): string {
  if (/\.search-results\.v2\.json$/i.test(outputPath)) {
    return outputPath.replace(/\.search-results\.v2\.json$/i, ".provider-executions.v1.json");
  }
  return `${outputPath}.provider-executions.v1.json`;
}

export function policyTraceOutputPath(outputPath: string): string {
  return `${outputPath}.provider-policy-trace.v1.json`;
}

function companionOutputPath(outputPath: string, fileName: string): string {
  return /search-results\.v2\.json$/i.test(outputPath)
    ? outputPath.replace(/search-results\.v2\.json$/i, fileName)
    : `${outputPath}.${fileName}`;
}

export function crawlFrontierOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "crawl-frontier.v1.json");
}

export function extractedContentOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "extracted-content.v1.json");
}

export function extractionTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "extraction-run-telemetry.v1.json");
}

export function structuredContentOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "structured-content.v1.json");
}

export function contentParseTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "content-parse-telemetry.v1.json");
}

export function sourceTargetPlanOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "source-target-plan.v1.json");
}

export function jobCollectionOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "job-collection.v1.json");
}

export function hiringSignalsOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "hiring-signals.v1.json");
}

export function sourceAdapterTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "source-adapter-run-telemetry.v1.json");
}

export function communitySourcePlanOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "community-source-plan.v1.json");
}

export function threadManifestOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "thread-manifest.v1.json");
}

export function communityThreadContextOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "community-thread-context.v1.json");
}

export function commentCollectionManifestOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "comment-collection-manifest.v1.json");
}

export function communityCommentContextOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "community-comment-context.v1.json");
}

export function communitySignalsOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "community-signals.v1.json");
}

export function communitySourceTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "community-source-run-telemetry.v1.json");
}

export function communityOutputDirectory(outputPath: string): string {
  return join(dirname(resolve(outputPath)), "community");
}

export function developerSourcePlanOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-source-plan.v1.json");
}

export function developerRepositoryCollectionOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-repository-collection.v1.json");
}

export function developerThreadManifestOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-thread-manifest.v1.json");
}

export function developerThreadMetadataOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-thread-metadata.v1.json");
}

export function developerCommentManifestOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-comment-collection-manifest.v1.json");
}

export function developerCommentMetadataOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-comment-metadata.v1.json");
}

export function developerSignalsOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-signals.v1.json");
}

export function developerSourceTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "developer-source-run-telemetry.v1.json");
}

export function developerOutputDirectory(outputPath: string): string {
  return join(dirname(resolve(outputPath)), "developer");
}

export function videoSourcePlanOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "video-source-plan.v1.json");
}

export function videoCollectionOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "video-collection.v1.json");
}

export function transcriptManifestOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "transcript-manifest.v1.json");
}

export function videoCommentManifestOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "video-comment-manifest.v1.json");
}

export function videoSignalsOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "video-signals.v1.json");
}

export function videoSourceTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "video-source-run-telemetry.v1.json");
}

export function videoOutputDirectory(outputPath: string): string {
  return join(dirname(resolve(outputPath)), "video");
}

export function specializedSourceContextOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "specialized-source-context.v1.json");
}

export function specializedSourceCandidatesOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "specialized-source-candidates.v1.json");
}

export function specializedSourcePlanOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "specialized-source-plan.v1.json");
}

export function specializedFindingsOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "specialized-findings.v1.json");
}

export function specializedSignalsOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "specialized-signals.v1.json");
}

export function specializedSourceTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "specialized-source-run-telemetry.v1.json");
}

function liveRequest(input: unknown, policy: LiveProviderPolicy): DiscoveryRequestV1 {
  const request = DiscoveryRequestV1Schema.parse(input);
  return DiscoveryRequestV1Schema.parse({
    ...request,
    discoveryMode: policy,
    providerPreference:
      policy === "free_only" ? "free_first" : policy === "paid_deep" ? "paid_only" : "paid_allowed",
  });
}

export interface RunDiscoveryFromFileOptions {
  providerMode?: ProviderRuntimeMode;
  providerPolicy?: LiveProviderPolicy;
  extractionMode?: ExtractionMode;
  maximumExtractions?: number;
  extractionDependencies?: ExtractionRunnerDependencies;
  structuredContentMode?: StructuredContentMode;
  maximumStructuredResources?: number;
  maximumDocumentResources?: number;
  structuredDependencies?: StructuredContentRunnerDependencies;
  sourceAdapterMode?: SourceAdapterMode;
  sourceFamilies?: ExecutableSourceFamily[];
  maximumHiringTargets?: number;
  maximumHiringBoardsPerTarget?: number;
  maximumHiringJobsPerBoard?: number;
  redditDepth?: RedditDepth;
  maximumRedditQueries?: number;
  maximumRedditSubreddits?: number;
  maximumRedditThreads?: number;
  maximumRedditThreadDrill?: number;
  githubDepth?: GitHubDepth;
  maximumGitHubQueries?: number;
  maximumGitHubRepositories?: number;
  maximumGitHubThreadDrill?: number;
  youtubeDepth?: VideoDepth;
  sourceAdapterDependencies?: HiringSourceRunnerDependencies;
  communitySourceAdapterDependencies?: CommunitySourceRunnerDependencies;
  developerSourceAdapterDependencies?: DeveloperSourceRunnerDependencies;
  videoSourceAdapterDependencies?: VideoSourceRunnerDependencies;
  specializedSourceAdapterDependencies?: SpecializedSourceRunnerDependencies;
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

function traceForDirectProvider(input: {
  queryId: string;
  providerId: string;
  paid: boolean;
  success: boolean;
  acceptedResults: number;
  failureCode?: string;
}): ProviderPolicyQueryTraceV1 {
  const attempt: ProviderPolicyAttemptV1 = {
    providerId: input.providerId,
    order: 1,
    attempted: true,
    outcome: input.success ? (input.acceptedResults > 0 ? "success" : "zero_results") : "failed",
    acceptedResults: input.acceptedResults,
    uniqueDomains: 0,
    duplicateRatio: 0,
    paid: input.paid,
    ...(input.failureCode === undefined ? {} : { safeFailureCode: input.failureCode }),
  };
  return {
    queryId: input.queryId,
    sourceZone: "general_web",
    searchMethod: "keyword_search",
    attempts: [attempt],
    finalDecision: input.success
      ? input.paid
        ? "paid_fallback_used"
        : "sufficient_free_coverage"
      : "all_providers_failed",
    ...(input.paid && input.success
      ? { paidFallbackReason: "The configured paid_deep policy permits direct paid search." }
      : {}),
  };
}

export async function runDiscoveryFromFile(
  inputPath: string,
  outputPath?: string,
  options: RunDiscoveryFromFileOptions = {},
) {
  const mode = options.providerMode ?? "fixture_only";
  const environment = options.environment ?? process.env;
  const configuration = parseLiveProviderConfiguration(environment, mode, options.providerPolicy);
  const extractionConfiguration = parseExtractionConfiguration(
    environment,
    options.extractionMode,
    options.maximumExtractions,
  );
  const structuredConfiguration = parseStructuredContentConfiguration(
    environment,
    options.structuredContentMode,
    options.maximumStructuredResources,
    options.maximumDocumentResources,
  );
  const sourceEnvironment: NodeJS.ProcessEnv = {
    ...environment,
    ...(options.redditDepth === undefined ? {} : { DISCOVERY_REDDIT_DEPTH: options.redditDepth }),
    ...(options.maximumRedditQueries === undefined
      ? {}
      : { DISCOVERY_REDDIT_MAX_QUERIES: String(options.maximumRedditQueries) }),
    ...(options.maximumRedditSubreddits === undefined
      ? {}
      : {
          DISCOVERY_REDDIT_MAX_DISCOVERED_SUBREDDITS: String(options.maximumRedditSubreddits),
          DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS: String(options.maximumRedditSubreddits),
        }),
    ...(options.maximumRedditThreads === undefined
      ? {}
      : { DISCOVERY_REDDIT_MAX_THREADS: String(options.maximumRedditThreads) }),
    ...(options.maximumRedditThreadDrill === undefined
      ? {}
      : options.redditDepth === "quick"
        ? { DISCOVERY_REDDIT_MAX_THREADS_DRILLED_QUICK: String(options.maximumRedditThreadDrill) }
        : options.redditDepth === "deep"
          ? { DISCOVERY_REDDIT_MAX_THREADS_DRILLED_DEEP: String(options.maximumRedditThreadDrill) }
          : {
              DISCOVERY_REDDIT_MAX_THREADS_DRILLED_DEFAULT: String(
                options.maximumRedditThreadDrill,
              ),
            }),
    ...(options.githubDepth === undefined ? {} : { DISCOVERY_GITHUB_DEPTH: options.githubDepth }),
    ...(options.maximumGitHubQueries === undefined
      ? {}
      : { DISCOVERY_GITHUB_MAX_QUERIES: String(options.maximumGitHubQueries) }),
    ...(options.maximumGitHubRepositories === undefined
      ? {}
      : { DISCOVERY_GITHUB_MAX_REPOSITORY_TARGETS: String(options.maximumGitHubRepositories) }),
    ...(options.maximumGitHubThreadDrill === undefined
      ? {}
      : options.githubDepth === "quick"
        ? { DISCOVERY_GITHUB_MAX_THREAD_DRILL_QUICK: String(options.maximumGitHubThreadDrill) }
        : options.githubDepth === "deep"
          ? { DISCOVERY_GITHUB_MAX_THREAD_DRILL_DEEP: String(options.maximumGitHubThreadDrill) }
          : {
              DISCOVERY_GITHUB_MAX_THREAD_DRILL_DEFAULT: String(options.maximumGitHubThreadDrill),
            }),
    ...(options.youtubeDepth === undefined
      ? {}
      : { DISCOVERY_YOUTUBE_DEPTH: options.youtubeDepth }),
  };
  const sourceConfiguration = parseSourceAdapterConfiguration(
    sourceEnvironment,
    options.sourceAdapterMode,
    options.sourceFamilies,
    options.maximumHiringTargets,
    options.maximumHiringBoardsPerTarget,
    options.maximumHiringJobsPerBoard,
  );
  if (
    structuredConfiguration.mode === "selected_resources" &&
    extractionConfiguration.mode !== "selected_public_pages"
  ) {
    throw new Error(
      "STRUCTURED_CONTENT_REQUIRES_EXTRACTION: selected_resources requires selected_public_pages extraction.",
    );
  }
  const untrustedRequest = await readRequestFile(inputPath);
  const request =
    mode === "live_search"
      ? liveRequest(untrustedRequest, configuration.policy)
      : DiscoveryRequestV1Schema.parse(untrustedRequest);
  const context =
    mode === "live_search"
      ? createLiveDiscoveryContext(configuration)
      : createDefaultFixtureContext();
  if (options.signal !== undefined) context.signal = options.signal;

  const result = await runDiscovery(request, context);
  const resolvedOutput = resolve(outputPath ?? defaultOutputPath(inputPath));
  await writeArtifactAtomically(resolvedOutput, result.artifact);

  let extractionArtifacts:
    | {
        extractionMode: "selected_public_pages";
        frontierPath: string;
        extractedContentPath: string;
        extractionTelemetryPath: string;
        extraction: Awaited<ReturnType<typeof runSelectedPublicPageExtraction>>;
      }
    | undefined;

  if (extractionConfiguration.mode === "selected_public_pages") {
    const extraction = await runSelectedPublicPageExtraction(
      result.artifact,
      extractionConfiguration,
      {
        ...(options.extractionDependencies ?? {}),
        allowStructuredDocuments:
          structuredConfiguration.mode === "selected_resources" ||
          options.extractionDependencies?.allowStructuredDocuments === true,
      },
      options.signal,
    );
    const frontierPath = crawlFrontierOutputPath(resolvedOutput);
    const extractedContentPath = extractedContentOutputPath(resolvedOutput);
    const extractionTelemetryPath = extractionTelemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(frontierPath, extraction.frontier);
    await writeJsonAtomically(extractedContentPath, extraction.extractedContent);
    await writeJsonAtomically(extractionTelemetryPath, extraction.telemetry);
    extractionArtifacts = {
      extractionMode: "selected_public_pages",
      frontierPath,
      extractedContentPath,
      extractionTelemetryPath,
      extraction,
    };
  }

  let structuredArtifacts:
    | {
        structuredContentMode: "selected_resources";
        structuredContentPath: string;
        contentParseTelemetryPath: string;
        structured: Awaited<ReturnType<typeof runSelectedStructuredContentParsing>>;
      }
    | undefined;

  if (structuredConfiguration.mode === "selected_resources") {
    if (extractionArtifacts === undefined) {
      throw new Error(
        "STRUCTURED_CONTENT_REQUIRES_EXTRACTION: no validated extraction artifacts were available.",
      );
    }
    const structured = await runSelectedStructuredContentParsing(
      result.artifact,
      extractionArtifacts.extraction.frontier,
      extractionArtifacts.extraction.extractedContent,
      extractionConfiguration,
      structuredConfiguration,
      options.structuredDependencies,
      options.signal,
    );
    const structuredContentPath = structuredContentOutputPath(resolvedOutput);
    const contentParseTelemetryPath = contentParseTelemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(structuredContentPath, structured.structuredContent);
    await writeJsonAtomically(contentParseTelemetryPath, structured.telemetry);
    structuredArtifacts = {
      structuredContentMode: "selected_resources",
      structuredContentPath,
      contentParseTelemetryPath,
      structured,
    };
  }

  const additionalPolicyQueries: ProviderPolicyQueryTraceV1[] = [];
  const sourceDependencies: HiringSourceRunnerDependencies = {
    ...(options.sourceAdapterDependencies ?? {}),
  };
  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("hiring") &&
    sourceDependencies.search === undefined &&
    mode === "live_search"
  ) {
    sourceDependencies.search = async (target, queries, signal) => {
      const output: Array<{ url: string; companyNameObserved?: string }> = [];
      for (const [index, query] of queries.entries()) {
        const queryId = `source_adapter_query_${sha256Hex(`${result.artifact.requestId}\n${target.targetId}\n${query}`)}`;
        const plan = SearchExecutionPlanV1Schema.parse({
          id: queryId,
          requestId: result.artifact.requestId,
          subproblemId: `source_adapter_target_${target.targetId}`,
          discoveryGoal: "source_mapping",
          query,
          sourceZone: "general_web",
          searchMethod: "keyword_search",
          signalIntent: "hiring",
          searchDepth: "shallow",
          providerPreference: request.providerPreference,
          domainPackIds: [],
          maximumResults: Math.min(10, configuration.budgets.maximumResultsPerProvider),
          stopPolicy: {
            maximumQueries: 1,
            maximumResults: Math.min(10, configuration.budgets.maximumResultsPerProvider),
            maximumExpansionDepth: 0,
            maximumRuntimeMs: sourceConfiguration.hiring.providerTimeoutMs,
            maximumPaidCredits: configuration.policy === "free_only" ? 0 : 1,
          },
          negative: false,
        });
        const route = routeProviders(plan, context.providers, configuration);
        if (route.behavior === "policy") {
          const executed = await executePolicyRoute({ plan, route, context, configuration });
          additionalPolicyQueries.push(executed.trace);
          for (const normalized of executed.results.map(normalizeResult)) {
            output.push({
              url: normalized.url,
              ...(normalized.authorOrCompany === undefined
                ? {}
                : { companyNameObserved: normalized.authorOrCompany }),
            });
          }
          continue;
        }
        for (const provider of route.providers) {
          assertProviderAllowedByPolicy(provider, configuration);
          const batch = await executeSearchPlan({
            executionId: context.idGenerator.next("execution"),
            plan,
            provider,
            now: () => context.clock.now(),
            ...(signal === undefined ? {} : { signal }),
            ...(context.liveExecutions === undefined
              ? {}
              : { liveExecutions: context.liveExecutions }),
          });
          const normalized = batch.results.map(normalizeResult);
          for (const item of normalized) {
            output.push({
              url: item.url,
              ...(item.authorOrCompany === undefined
                ? {}
                : { companyNameObserved: item.authorOrCompany }),
            });
          }
          additionalPolicyQueries.push(
            traceForDirectProvider({
              queryId,
              providerId: provider.id,
              paid: provider.category === "paid",
              success: batch.errors.length === 0,
              acceptedResults: normalized.length,
              ...(batch.errors[0]?.code === undefined ? {} : { failureCode: batch.errors[0].code }),
            }),
          );
          if (route.behavior !== "fanout" && normalized.length > 0) break;
        }
        if (index + 1 >= sourceConfiguration.hiring.maximumDiscoveryQueriesPerTarget) break;
      }
      return [...new Map(output.map((item) => [item.url, item])).values()];
    };
  }

  const specializedDependencies: SpecializedSourceRunnerDependencies = {
    ...(options.specializedSourceAdapterDependencies ?? {}),
  };
  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("specialized") &&
    mode === "live_search"
  ) {
    if (specializedDependencies.search === undefined) {
      specializedDependencies.search = async (query, maximumResults, signal) => {
        const queryId = `specialized_query_${sha256Hex(`${result.artifact.requestId}\n${query}`)}`;
        const maximum = Math.min(
          Math.max(1, maximumResults),
          configuration.budgets.maximumResultsPerProvider,
        );
        const plan = SearchExecutionPlanV1Schema.parse({
          id: queryId,
          requestId: result.artifact.requestId,
          subproblemId: "specialized_source_discovery",
          discoveryGoal: "source_mapping",
          query,
          sourceZone: "general_web",
          searchMethod: "keyword_search",
          signalIntent: "general_relevance",
          searchDepth: "shallow",
          providerPreference: request.providerPreference,
          domainPackIds: [],
          maximumResults: maximum,
          stopPolicy: {
            maximumQueries: 1,
            maximumResults: maximum,
            maximumExpansionDepth: 0,
            maximumRuntimeMs: sourceConfiguration.specialized.requestTimeoutMs,
            maximumPaidCredits: configuration.policy === "free_only" ? 0 : 1,
          },
          negative: false,
        });
        const route = routeProviders(plan, context.providers, configuration);
        if (route.behavior === "policy") {
          const executed = await executePolicyRoute({ plan, route, context, configuration });
          additionalPolicyQueries.push(executed.trace);
          return executed.results
            .map(normalizeResult)
            .slice(0, maximum)
            .map((item) => ({
              url: item.url,
              title: item.title,
              snippet: item.snippet,
              ...(item.publishedAt === undefined ? {} : { publishedAt: item.publishedAt }),
              ...(item.authorOrCompany === undefined
                ? {}
                : { authorOrCompany: item.authorOrCompany }),
            }));
        }
        const output: Array<{
          url: string;
          title: string;
          snippet?: string;
          publishedAt?: string;
          authorOrCompany?: string;
        }> = [];
        for (const provider of route.providers) {
          assertProviderAllowedByPolicy(provider, configuration);
          const batch = await executeSearchPlan({
            executionId: context.idGenerator.next("execution"),
            plan,
            provider,
            now: () => context.clock.now(),
            ...(signal === undefined ? {} : { signal }),
            ...(context.liveExecutions === undefined
              ? {}
              : { liveExecutions: context.liveExecutions }),
          });
          const normalized = batch.results.map(normalizeResult).slice(0, maximum);
          output.push(
            ...normalized.map((item) => ({
              url: item.url,
              title: item.title,
              snippet: item.snippet,
              ...(item.publishedAt === undefined ? {} : { publishedAt: item.publishedAt }),
              ...(item.authorOrCompany === undefined
                ? {}
                : { authorOrCompany: item.authorOrCompany }),
            })),
          );
          additionalPolicyQueries.push(
            traceForDirectProvider({
              queryId,
              providerId: provider.id,
              paid: provider.category === "paid",
              success: batch.errors.length === 0,
              acceptedResults: normalized.length,
              ...(batch.errors[0]?.code === undefined ? {} : { failureCode: batch.errors[0].code }),
            }),
          );
          if (route.behavior !== "fanout" && normalized.length > 0) break;
        }
        return [...new Map(output.map((item) => [item.url, item])).values()].slice(0, maximum);
      };
    }
    if (specializedDependencies.fetcher === undefined) {
      specializedDependencies.fetcher = createSpecializedPublicFetcher(extractionConfiguration);
    }
  }

  let hiringSourceAdapterArtifacts:
    | {
        sourceAdapterMode: "selected_sources";
        sourceTargetPlanPath: string;
        jobCollectionPath: string;
        hiringSignalsPath: string;
        sourceAdapterTelemetryPath: string;
        sourceAdapters: Awaited<ReturnType<typeof runSelectedHiringSourceAdapters>>;
      }
    | undefined;

  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("hiring")
  ) {
    const sourceAdapters = await runSelectedHiringSourceAdapters({
      request,
      searchResults: result.artifact,
      ...(extractionArtifacts === undefined
        ? {}
        : { extractedContent: extractionArtifacts.extraction.extractedContent }),
      ...(structuredArtifacts === undefined
        ? {}
        : { structuredContent: structuredArtifacts.structured.structuredContent }),
      sourceConfiguration,
      extractionConfiguration,
      providerPolicy: configuration.policy,
      dependencies: sourceDependencies,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    const sourceTargetPlanPath = sourceTargetPlanOutputPath(resolvedOutput);
    const jobCollectionPath = jobCollectionOutputPath(resolvedOutput);
    const hiringSignalsPath = hiringSignalsOutputPath(resolvedOutput);
    const sourceAdapterTelemetryPath = sourceAdapterTelemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(sourceTargetPlanPath, sourceAdapters.sourceTargetPlan);
    await writeJsonAtomically(jobCollectionPath, sourceAdapters.jobCollection);
    await writeJsonAtomically(hiringSignalsPath, sourceAdapters.hiringSignals);
    await writeJsonAtomically(sourceAdapterTelemetryPath, sourceAdapters.telemetry);
    hiringSourceAdapterArtifacts = {
      sourceAdapterMode: "selected_sources",
      sourceTargetPlanPath,
      jobCollectionPath,
      hiringSignalsPath,
      sourceAdapterTelemetryPath,
      sourceAdapters,
    };
  }

  let communitySourceAdapterArtifacts:
    | {
        communitySourcePlanPath: string;
        threadManifestPath: string;
        communityThreadContextPath: string;
        commentCollectionManifestPath: string;
        communityCommentContextPath: string;
        communitySignalsPath: string;
        communitySourceTelemetryPath: string;
        communityDirectory: string;
        communitySourceAdapters: Awaited<ReturnType<typeof runSelectedCommunitySourceAdapters>>;
      }
    | undefined;

  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("community")
  ) {
    const communitySourceAdapters = await runSelectedCommunitySourceAdapters({
      request,
      searchResults: result.artifact,
      sourceConfiguration,
      ...(options.communitySourceAdapterDependencies === undefined
        ? {}
        : { dependencies: options.communitySourceAdapterDependencies }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    const communitySourcePlanPath = communitySourcePlanOutputPath(resolvedOutput);
    const threadManifestPath = threadManifestOutputPath(resolvedOutput);
    const communityThreadContextPath = communityThreadContextOutputPath(resolvedOutput);
    const commentCollectionManifestPath = commentCollectionManifestOutputPath(resolvedOutput);
    const communityCommentContextPath = communityCommentContextOutputPath(resolvedOutput);
    const communitySignalsPath = communitySignalsOutputPath(resolvedOutput);
    const communitySourceTelemetryPath = communitySourceTelemetryOutputPath(resolvedOutput);
    const communityDirectory = communityOutputDirectory(resolvedOutput);
    await writeJsonAtomically(communitySourcePlanPath, communitySourceAdapters.plan);
    await writeJsonAtomically(threadManifestPath, communitySourceAdapters.threadManifest);
    await writeJsonAtomically(communityThreadContextPath, communitySourceAdapters.threadContext);
    await writeJsonAtomically(
      commentCollectionManifestPath,
      communitySourceAdapters.commentManifest,
    );
    await writeJsonAtomically(communityCommentContextPath, communitySourceAdapters.commentContext);
    await writeJsonAtomically(communitySignalsPath, communitySourceAdapters.signals);
    await writeJsonAtomically(communitySourceTelemetryPath, communitySourceAdapters.telemetry);
    for (const thread of communitySourceAdapters.threads) {
      await writeJsonAtomically(
        join(communityDirectory, "threads", `${thread.artifactId}.thread.v1.json`),
        thread,
      );
    }
    for (const collection of communitySourceAdapters.commentCollections) {
      await writeJsonAtomically(
        join(
          communityDirectory,
          "comments",
          `${collection.threadArtifactId}.comment_collection.v1.json`,
        ),
        collection,
      );
    }
    communitySourceAdapterArtifacts = {
      communitySourcePlanPath,
      threadManifestPath,
      communityThreadContextPath,
      commentCollectionManifestPath,
      communityCommentContextPath,
      communitySignalsPath,
      communitySourceTelemetryPath,
      communityDirectory,
      communitySourceAdapters,
    };
  }

  let developerSourceAdapterArtifacts:
    | {
        developerSourcePlanPath: string;
        developerRepositoryCollectionPath: string;
        developerThreadManifestPath: string;
        developerThreadMetadataPath: string;
        developerCommentManifestPath: string;
        developerCommentMetadataPath: string;
        developerSignalsPath: string;
        developerSourceTelemetryPath: string;
        developerDirectory: string;
        developerSourceAdapters: Awaited<ReturnType<typeof runSelectedDeveloperSourceAdapters>>;
      }
    | undefined;

  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("developer")
  ) {
    const developerSourceAdapters = await runSelectedDeveloperSourceAdapters({
      request,
      searchResults: result.artifact,
      sourceConfiguration,
      ...(options.developerSourceAdapterDependencies === undefined
        ? {}
        : { dependencies: options.developerSourceAdapterDependencies }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    const developerSourcePlanPath = developerSourcePlanOutputPath(resolvedOutput);
    const developerRepositoryCollectionPath =
      developerRepositoryCollectionOutputPath(resolvedOutput);
    const developerThreadManifestPath = developerThreadManifestOutputPath(resolvedOutput);
    const developerThreadMetadataPath = developerThreadMetadataOutputPath(resolvedOutput);
    const developerCommentManifestPath = developerCommentManifestOutputPath(resolvedOutput);
    const developerCommentMetadataPath = developerCommentMetadataOutputPath(resolvedOutput);
    const developerSignalsPath = developerSignalsOutputPath(resolvedOutput);
    const developerSourceTelemetryPath = developerSourceTelemetryOutputPath(resolvedOutput);
    const developerDirectory = developerOutputDirectory(resolvedOutput);
    await writeJsonAtomically(developerSourcePlanPath, developerSourceAdapters.plan);
    await writeJsonAtomically(
      developerRepositoryCollectionPath,
      developerSourceAdapters.repositoryCollection,
    );
    await writeJsonAtomically(developerThreadManifestPath, developerSourceAdapters.threadManifest);
    await writeJsonAtomically(developerThreadMetadataPath, developerSourceAdapters.threadMetadata);
    await writeJsonAtomically(
      developerCommentManifestPath,
      developerSourceAdapters.commentManifest,
    );
    await writeJsonAtomically(
      developerCommentMetadataPath,
      developerSourceAdapters.commentMetadata,
    );
    await writeJsonAtomically(developerSignalsPath, developerSourceAdapters.signals);
    await writeJsonAtomically(developerSourceTelemetryPath, developerSourceAdapters.telemetry);
    for (const thread of developerSourceAdapters.threads) {
      await writeJsonAtomically(
        join(developerDirectory, "threads", `${thread.artifactId}.thread.v1.json`),
        thread,
      );
    }
    for (const collection of developerSourceAdapters.commentCollections) {
      await writeJsonAtomically(
        join(
          developerDirectory,
          "comments",
          `${collection.threadArtifactId}.comment_collection.v1.json`,
        ),
        collection,
      );
    }
    developerSourceAdapterArtifacts = {
      developerSourcePlanPath,
      developerRepositoryCollectionPath,
      developerThreadManifestPath,
      developerThreadMetadataPath,
      developerCommentManifestPath,
      developerCommentMetadataPath,
      developerSignalsPath,
      developerSourceTelemetryPath,
      developerDirectory,
      developerSourceAdapters,
    };
  }

  let videoSourceAdapterArtifacts:
    | {
        videoSourcePlanPath: string;
        videoCollectionPath: string;
        transcriptManifestPath: string;
        videoCommentManifestPath: string;
        videoSignalsPath: string;
        videoSourceTelemetryPath: string;
        videoDirectory: string;
        videoSourceAdapters: Awaited<ReturnType<typeof runSelectedVideoSourceAdapters>>;
      }
    | undefined;

  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("video")
  ) {
    const videoRequest = DiscoveryRequestV1Schema.parse({
      ...request,
      requestId: result.artifact.requestId,
    });
    const videoSourceAdapters = await runSelectedVideoSourceAdapters({
      request: videoRequest,
      sourceConfiguration,
      ...(options.videoSourceAdapterDependencies === undefined
        ? {}
        : { dependencies: options.videoSourceAdapterDependencies }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    const videoSourcePlanPath = videoSourcePlanOutputPath(resolvedOutput);
    const videoCollectionPath = videoCollectionOutputPath(resolvedOutput);
    const transcriptManifestPath = transcriptManifestOutputPath(resolvedOutput);
    const videoCommentManifestPath = videoCommentManifestOutputPath(resolvedOutput);
    const videoSignalsPath = videoSignalsOutputPath(resolvedOutput);
    const videoSourceTelemetryPath = videoSourceTelemetryOutputPath(resolvedOutput);
    const videoDirectory = videoOutputDirectory(resolvedOutput);
    await writeJsonAtomically(videoSourcePlanPath, videoSourceAdapters.plan);
    await writeJsonAtomically(videoCollectionPath, videoSourceAdapters.collection);
    await writeJsonAtomically(transcriptManifestPath, videoSourceAdapters.transcriptManifest);
    await writeJsonAtomically(videoCommentManifestPath, videoSourceAdapters.commentManifest);
    await writeJsonAtomically(videoSignalsPath, videoSourceAdapters.signals);
    await writeJsonAtomically(videoSourceTelemetryPath, videoSourceAdapters.telemetry);
    for (const transcript of videoSourceAdapters.transcripts) {
      await writeJsonAtomically(
        join(videoDirectory, "transcripts", `${transcript.artifactId}.transcript.v1.json`),
        transcript,
      );
    }
    for (const collection of videoSourceAdapters.commentCollections) {
      await writeJsonAtomically(
        join(
          videoDirectory,
          "comments",
          `${collection.artifactId}.video_comment_collection.v1.json`,
        ),
        collection,
      );
    }
    videoSourceAdapterArtifacts = {
      videoSourcePlanPath,
      videoCollectionPath,
      transcriptManifestPath,
      videoCommentManifestPath,
      videoSignalsPath,
      videoSourceTelemetryPath,
      videoDirectory,
      videoSourceAdapters,
    };
  }

  let specializedSourceAdapterArtifacts:
    | {
        specializedSourceContextPath: string;
        specializedSourceCandidatesPath: string;
        specializedSourcePlanPath: string;
        specializedFindingsPath: string;
        specializedSignalsPath: string;
        specializedSourceTelemetryPath: string;
        specializedSourceAdapters: Awaited<ReturnType<typeof runSelectedSpecializedSourceAdapters>>;
      }
    | undefined;

  if (
    sourceConfiguration.mode === "selected_sources" &&
    sourceConfiguration.sourceFamilies.includes("specialized")
  ) {
    const specializedRequest = DiscoveryRequestV1Schema.parse({
      ...request,
      requestId: result.artifact.requestId,
    });
    const specializedSourceAdapters = await runSelectedSpecializedSourceAdapters({
      request: specializedRequest,
      sourceConfiguration,
      providerPolicy: configuration.policy,
      dependencies: specializedDependencies,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    const specializedSourceContextPath = specializedSourceContextOutputPath(resolvedOutput);
    const specializedSourceCandidatesPath = specializedSourceCandidatesOutputPath(resolvedOutput);
    const specializedSourcePlanPath = specializedSourcePlanOutputPath(resolvedOutput);
    const specializedFindingsPath = specializedFindingsOutputPath(resolvedOutput);
    const specializedSignalsPath = specializedSignalsOutputPath(resolvedOutput);
    const specializedSourceTelemetryPath = specializedSourceTelemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(specializedSourceContextPath, specializedSourceAdapters.context);
    await writeJsonAtomically(
      specializedSourceCandidatesPath,
      specializedSourceAdapters.candidates,
    );
    await writeJsonAtomically(specializedSourcePlanPath, specializedSourceAdapters.plan);
    await writeJsonAtomically(specializedFindingsPath, specializedSourceAdapters.findings);
    await writeJsonAtomically(specializedSignalsPath, specializedSourceAdapters.signals);
    await writeJsonAtomically(specializedSourceTelemetryPath, specializedSourceAdapters.telemetry);
    specializedSourceAdapterArtifacts = {
      specializedSourceContextPath,
      specializedSourceCandidatesPath,
      specializedSourcePlanPath,
      specializedFindingsPath,
      specializedSignalsPath,
      specializedSourceTelemetryPath,
      specializedSourceAdapters,
    };
  }

  let liveArtifacts:
    | {
        telemetryPath: string;
        telemetry: ReturnType<typeof LiveProviderRunTelemetryV1Schema.parse>;
        policyTracePath: string;
        policyTrace: ReturnType<typeof ProviderPolicyTraceV1Schema.parse>;
      }
    | undefined;

  if (mode === "live_search") {
    if (context.liveBudget === undefined) {
      throw new Error("Live discovery completed without an initialized provider budget.");
    }
    const providerExecutions = context.liveExecutions?.list() ?? result.providerExecutions;
    const telemetry = LiveProviderRunTelemetryV1Schema.parse({
      schemaVersion: "1.0",
      artifactKind: "live_provider_run_telemetry.v1",
      requestId: result.artifact.requestId,
      providerMode: mode,
      configurationFingerprint: publicConfigurationFingerprint(configuration),
      generatedAt: context.clock.now(),
      providerExecutions,
      budget: context.liveBudget.snapshot(),
      usage: summarizeLiveProviderUsage(providerExecutions),
      warnings: result.artifact.warnings,
    });
    const resolvedTelemetry = telemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(resolvedTelemetry, telemetry);

    if (result.policyTrace === undefined) {
      throw new Error("Live discovery completed without a provider policy trace.");
    }
    const allQueries = [...result.policyTrace.queries, ...additionalPolicyQueries];
    const policyTrace = ProviderPolicyTraceV1Schema.parse({
      ...result.policyTrace,
      queries: allQueries,
      paidProviderAttempted: allQueries.some((query) =>
        query.attempts.some((attempt) => attempt.paid && attempt.attempted),
      ),
      paidFallbackUsed: allQueries.some((query) => query.finalDecision === "paid_fallback_used"),
      warnings: [
        ...new Set([
          ...result.policyTrace.warnings,
          ...(additionalPolicyQueries.length === 0
            ? []
            : [
                "Bounded careers-source discovery reused the current Provider Router and provider policy.",
              ]),
        ]),
      ],
    });
    const resolvedPolicyTrace = policyTraceOutputPath(resolvedOutput);
    await writeJsonAtomically(resolvedPolicyTrace, policyTrace);
    liveArtifacts = {
      telemetryPath: resolvedTelemetry,
      telemetry,
      policyTracePath: resolvedPolicyTrace,
      policyTrace,
    };
  }

  return {
    result,
    outputPath: resolvedOutput,
    providerMode: mode,
    providerPolicy: configuration.policy,
    extractionMode: extractionConfiguration.mode,
    structuredContentMode: structuredConfiguration.mode,
    sourceAdapterMode: sourceConfiguration.mode,
    sourceFamilies: sourceConfiguration.sourceFamilies,
    ...(liveArtifacts ?? {}),
    ...(extractionArtifacts ?? {}),
    ...(structuredArtifacts ?? {}),
    ...(hiringSourceAdapterArtifacts ?? {}),
    ...(communitySourceAdapterArtifacts ?? {}),
    ...(developerSourceAdapterArtifacts ?? {}),
    ...(videoSourceAdapterArtifacts ?? {}),
    ...(specializedSourceAdapterArtifacts ?? {}),
  };
}
