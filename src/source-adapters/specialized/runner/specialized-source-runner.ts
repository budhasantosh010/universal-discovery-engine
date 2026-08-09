import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { PublicHttpFetcher } from "../../../extraction/fetch/public-http-fetcher.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import { registrableDomain } from "../../hiring/discovery/official-domain-validator.js";
import {
  SpecializedFindingsArtifactV1Schema,
  SpecializedSourceRunTelemetryArtifactV1Schema,
  type SpecializedFindingsArtifactV1,
  type SpecializedFindingV1,
  type SpecializedSourceCandidateCollectionArtifactV1,
  type SpecializedSourceContextArtifactV1,
  type SpecializedSourcePlanArtifactV1,
  type SpecializedSourceRegistryV1,
  type SpecializedSourceRunTelemetryArtifactV1,
  type SpecializedSourceSelectionV1,
} from "../../contracts/specialized.js";
import {
  deterministicSpecializedFindingsId,
  deterministicSpecializedTelemetryId,
} from "../../contracts/specialized-identity.js";
import { ArxivPublicApiAdapter } from "../adapters/arxiv-public-api.js";
import { DiggAiCliAdapter, DiggAdapterError } from "../adapters/digg-ai-cli.js";
import {
  TechmemeAdapterError,
  TechmemePublicArchiveAdapter,
  type SpecializedProviderSearch,
} from "../adapters/techmeme-public-archive.js";
import { buildSpecializedSourceContext } from "../context/specialized-context.js";
import {
  evaluateSpecializedCandidates,
  type SpecializedCandidateProbe,
  type SpecializedSearchResult,
} from "../discovery/specialized-candidate-evaluator.js";
import { executeGenericSpecializedSource } from "../generic/generic-specialized-executor.js";
import { probeSpecializedCandidate } from "../generic/specialized-public-fetch.js";
import {
  buildSpecializedDiscoveryQueries,
  calculateSpecializedCoverage,
  finalizeSpecializedSourcePlan,
  selectKnownSpecializedSources,
  selectionsFromDynamicCandidates,
} from "../planning/specialized-source-planner.js";
import {
  assertSpecializedRegistryDigest,
  loadSpecializedRegistry,
  SPECIALIZED_DEDICATED_ADAPTER_ALLOWLIST,
} from "../registry/specialized-source-registry.js";
import { analyzeSpecializedSignals } from "../signals/specialized-signal-analyzer.js";

export interface SpecializedSourceRunnerDependencies {
  search?: SpecializedProviderSearch;
  fetcher?: PublicHttpFetcher;
  arxivAdapter?: ArxivPublicApiAdapter;
  techmemeAdapter?: TechmemePublicArchiveAdapter;
  diggAdapter?: DiggAiCliAdapter;
  clock?: () => Date;
  probeCandidate?: typeof probeSpecializedCandidate;
  arxivPdfDrill?: (
    finding: SpecializedFindingV1,
    signal?: AbortSignal,
  ) => Promise<{ success: boolean; limitation?: string }>;
}

export interface SpecializedSourceRunnerResult {
  context: SpecializedSourceContextArtifactV1;
  registry: SpecializedSourceRegistryV1;
  candidates: SpecializedSourceCandidateCollectionArtifactV1;
  plan: SpecializedSourcePlanArtifactV1;
  findings: SpecializedFindingsArtifactV1;
  signals: ReturnType<typeof analyzeSpecializedSignals>;
  telemetry: SpecializedSourceRunTelemetryArtifactV1;
  providerStates: {
    arxiv: "not_selected" | "healthy" | "degraded";
    techmeme: "not_selected" | "healthy" | "degraded";
    digg: "not_selected" | "healthy" | "binary_missing" | "degraded";
  };
}

function arxivPdfDrillBudget(
  request: DiscoveryRequestV1,
  configuration: SourceAdapterConfiguration,
): number {
  switch (request.answerRequirement.completenessTarget) {
    case "high_recall":
      return configuration.specialized.arxivPdfDrillDeep;
    case "high_precision":
      return configuration.specialized.arxivPdfDrillQuick;
    default:
      return configuration.specialized.arxivPdfDrillDefault;
  }
}

function temporal(
  request: DiscoveryRequestV1,
): { startDate?: string; endDate?: string } | undefined {
  const requestTemporal = request.temporal;
  if (
    requestTemporal === undefined ||
    (requestTemporal.startDate === undefined && requestTemporal.endDate === undefined)
  ) {
    return undefined;
  }
  return {
    ...(requestTemporal.startDate === undefined ? {} : { startDate: requestTemporal.startDate }),
    ...(requestTemporal.endDate === undefined ? {} : { endDate: requestTemporal.endDate }),
  };
}

function dedupeFindings(findings: SpecializedFindingV1[]): {
  findings: SpecializedFindingV1[];
  duplicatesRemoved: number;
} {
  const map = new Map<string, SpecializedFindingV1>();
  let duplicatesRemoved = 0;
  for (const finding of findings) {
    const key =
      finding.doi?.toLowerCase() ??
      finding.sourceNativeId?.toLowerCase() ??
      finding.url.toLowerCase();
    const existing = map.get(key);
    if (existing === undefined) {
      map.set(key, finding);
      continue;
    }
    duplicatesRemoved += 1;
    if (finding.sourceConfidence > existing.sourceConfidence) map.set(key, finding);
  }
  return { findings: [...map.values()], duplicatesRemoved };
}

function selectionKey(selection: SpecializedSourceSelectionV1): string {
  return selection.sourceId ?? selection.candidateId ?? selection.domain;
}

export async function runSelectedSpecializedSourceAdapters(input: {
  request: DiscoveryRequestV1;
  sourceConfiguration: SourceAdapterConfiguration;
  providerPolicy: "free_only" | "balanced" | "paid_deep";
  dependencies?: SpecializedSourceRunnerDependencies;
  signal?: AbortSignal;
}): Promise<SpecializedSourceRunnerResult> {
  if (
    input.sourceConfiguration.mode !== "selected_sources" ||
    !input.sourceConfiguration.sourceFamilies.includes("specialized") ||
    !input.sourceConfiguration.specialized.enabled
  ) {
    throw new Error(
      "Specialized source runner requires selected_sources with the enabled specialized family.",
    );
  }
  const requestId = input.request.requestId ?? "request";
  const now = input.dependencies?.clock?.() ?? new Date();
  const observedAt = now.toISOString();
  const context = buildSpecializedSourceContext(input.request);
  const registry = await loadSpecializedRegistry(
    input.sourceConfiguration.specialized.registryPath,
  );
  assertSpecializedRegistryDigest(registry);
  const known = selectKnownSpecializedSources({
    requestId,
    context,
    registry,
    configuration: input.sourceConfiguration,
    providerPolicy: input.providerPolicy,
  });
  const coverageBefore = calculateSpecializedCoverage(context, known.sources);
  const discoveryQueries = buildSpecializedDiscoveryQueries({
    requestId,
    context,
    coverage: coverageBefore,
    configuration: input.sourceConfiguration,
  });

  const searchResults: SpecializedSearchResult[] = [];
  const warnings: string[] = [];
  if (discoveryQueries.length > 0 && input.dependencies?.search === undefined) {
    warnings.push(
      "SPECIALIZED_DYNAMIC_SEARCH_UNAVAILABLE: Dynamic source discovery was required but no approved Provider Router search dependency was available.",
    );
  } else if (input.dependencies?.search !== undefined) {
    for (const query of discoveryQueries) {
      try {
        const results = await input.dependencies.search(query.query, 10, input.signal);
        searchResults.push(
          ...results.map((result) => ({
            ...result,
            queryId: query.queryId,
            signalType: query.signalType,
          })),
        );
      } catch (error) {
        warnings.push(
          `Dynamic source-discovery query failed safely: ${error instanceof Error ? error.message.slice(0, 250) : "unknown failure"}`,
        );
      }
    }
  }

  const probes = new Map<string, SpecializedCandidateProbe>();
  let candidateProbeAttempts = 0;
  if (input.dependencies?.fetcher !== undefined && searchResults.length > 0) {
    const representative = new Map<string, string>();
    for (const result of searchResults) {
      try {
        const rootDomain = registrableDomain(result.url);
        if (!representative.has(rootDomain)) representative.set(rootDomain, result.url);
      } catch {
        // Candidate evaluator will reject invalid URLs as well.
      }
    }
    const probe = input.dependencies.probeCandidate ?? probeSpecializedCandidate;
    for (const [domain, url] of [...representative.entries()].slice(
      0,
      Math.min(
        input.sourceConfiguration.specialized.maximumCandidates,
        input.sourceConfiguration.specialized.maximumTotalPages,
      ),
    )) {
      candidateProbeAttempts += 1;
      const result = await probe({
        fetcher: input.dependencies.fetcher,
        url,
        maximumBytes: input.sourceConfiguration.specialized.maximumResponseBytes,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
      probes.set(domain, result);
    }
  }

  let candidates: SpecializedSourceCandidateCollectionArtifactV1;
  if (searchResults.length === 0) {
    const withoutId = {
      schemaVersion: "1.0" as const,
      artifactKind: "specialized_source_candidates.v1" as const,
      requestId,
      specializedSourceContextArtifactId: context.artifactId,
      candidates: [],
      summary: {
        searchResultsEvaluated: 0,
        uniqueDomains: 0,
        candidatesAccepted: 0,
        candidatesRejected: 0,
      },
      warnings,
    };
    const { deterministicSpecializedCandidatesId } =
      await import("../../contracts/specialized-identity.js");
    candidates = {
      ...withoutId,
      artifactId: deterministicSpecializedCandidatesId(withoutId),
    };
  } else {
    candidates = evaluateSpecializedCandidates({
      requestId,
      context,
      searchResults,
      probes,
      configuration: input.sourceConfiguration,
      now,
    });
  }
  const dynamicSources = selectionsFromDynamicCandidates({
    requestId,
    candidates: candidates.candidates,
    configuration: input.sourceConfiguration,
  });
  const plan = finalizeSpecializedSourcePlan({
    requestId,
    context,
    registry,
    packs: known.packs,
    knownSources: known.sources,
    coverageBefore,
    discoveryQueries,
    dynamicSources,
    configuration: input.sourceConfiguration,
  });

  const selected = [...plan.knownSources, ...plan.selectedDynamicSources].slice(
    0,
    input.sourceConfiguration.specialized.maximumSelectedSources,
  );
  const allFindings: SpecializedFindingV1[] = [];
  const successfulSelections = new Set<string>();
  const partialSelections = new Set<string>();
  let genericSearchFindings = 0;
  let feedFindings = 0;
  let pageFindings = 0;
  let dedicatedAdapterFindings = 0;
  let genericSiteSearchRequests = 0;
  let feedRequests = 0;
  let pageExtractionAttempts = candidateProbeAttempts;
  let dedicatedAdapterAttempts = 0;
  let sourceFailures = 0;
  let arxivPdfDrills = 0;
  let remainingPageExtractions = Math.max(
    0,
    input.sourceConfiguration.specialized.maximumTotalPages - candidateProbeAttempts,
  );
  const providerStates: SpecializedSourceRunnerResult["providerStates"] = {
    arxiv: "not_selected",
    techmeme: "not_selected",
    digg: "not_selected",
  };
  const sourceById = new Map(registry.sources.map((source) => [source.sourceId, source]));
  const arxiv =
    input.dependencies?.arxivAdapter ??
    new ArxivPublicApiAdapter(input.sourceConfiguration, {
      observedAt: () => now,
    });
  const digg =
    input.dependencies?.diggAdapter ??
    new DiggAiCliAdapter(input.sourceConfiguration, {
      observedAt: () => now,
    });
  const techmeme =
    input.dependencies?.techmemeAdapter ??
    (input.dependencies?.search !== undefined && input.dependencies.fetcher !== undefined
      ? new TechmemePublicArchiveAdapter(input.sourceConfiguration, {
          search: input.dependencies.search,
          fetcher: input.dependencies.fetcher,
          observedAt: () => now,
        })
      : undefined);
  const requestTemporal = temporal(input.request);

  for (const selection of selected) {
    const key = selectionKey(selection);
    const descriptor =
      selection.sourceId === undefined ? undefined : sourceById.get(selection.sourceId);
    const dedicatedRoute = descriptor?.routes.find((route) => route.route === "dedicated_adapter");
    let dedicatedFailed = false;
    if (dedicatedRoute?.route === "dedicated_adapter") {
      if (!SPECIALIZED_DEDICATED_ADAPTER_ALLOWLIST.has(dedicatedRoute.adapterId)) {
        throw new Error(
          `Unapproved dedicated adapter ${dedicatedRoute.adapterId} reached execution.`,
        );
      }
      dedicatedAdapterAttempts += 1;
      try {
        let findings: SpecializedFindingV1[] = [];
        if (dedicatedRoute.adapterId === "arxiv_public_api") {
          providerStates.arxiv = "healthy";
          findings = await arxiv.search({
            requestId,
            context,
            ...(requestTemporal === undefined ? {} : { temporal: requestTemporal }),
            maximumResults: input.sourceConfiguration.specialized.arxivMaximumResults,
            ...(input.signal === undefined ? {} : { signal: input.signal }),
          });
          if (findings.length === 0) providerStates.arxiv = "degraded";
        } else if (dedicatedRoute.adapterId === "techmeme_public_archive") {
          providerStates.techmeme = "healthy";
          if (techmeme === undefined)
            throw new TechmemeAdapterError(
              "TECHMEME_SEARCH_FAILED",
              "Techmeme dedicated adapter requires the approved search and public-fetch dependencies.",
            );
          findings = await techmeme.search({
            requestId,
            context,
            ...(requestTemporal === undefined ? {} : { temporal: requestTemporal }),
            ...(input.signal === undefined ? {} : { signal: input.signal }),
          });
          if (findings.length === 0) providerStates.techmeme = "degraded";
        } else if (dedicatedRoute.adapterId === "digg_ai_clusters") {
          providerStates.digg = "healthy";
          findings = await digg.search({
            requestId,
            context,
            maximumResults: 20,
            ...(input.signal === undefined ? {} : { signal: input.signal }),
          });
          if (findings.length === 0) providerStates.digg = "degraded";
        }
        allFindings.push(...findings);
        dedicatedAdapterFindings += findings.length;
        if (findings.length > 0) successfulSelections.add(key);
        else partialSelections.add(key);
      } catch (error) {
        dedicatedFailed = true;
        sourceFailures += 1;
        partialSelections.add(key);
        if (error instanceof DiggAdapterError && error.code === "DIGG_BINARY_MISSING") {
          providerStates.digg = "binary_missing";
          warnings.push(error.message);
        } else {
          if (selection.sourceId === "arxiv") providerStates.arxiv = "degraded";
          if (selection.sourceId === "techmeme") providerStates.techmeme = "degraded";
          if (selection.sourceId === "digg_ai") providerStates.digg = "degraded";
          warnings.push(
            `${dedicatedRoute.adapterId} degraded safely: ${error instanceof Error ? error.message.slice(0, 300) : "unknown failure"}`,
          );
        }
      }
    }

    const genericRoutes =
      descriptor?.routes.filter((route) => route.route !== "dedicated_adapter") ??
      [selection.selectedRoute].filter((route) => route.route !== "dedicated_adapter");
    if (
      input.dependencies?.search !== undefined &&
      input.dependencies.fetcher !== undefined &&
      (dedicatedRoute === undefined || dedicatedFailed || !selection.registered) &&
      genericRoutes.length > 0
    ) {
      const candidateProbe =
        selection.candidateId === undefined ? undefined : probes.get(selection.domain);
      const generic = await executeGenericSpecializedSource({
        requestId,
        context,
        selection,
        search: input.dependencies.search,
        fetcher: input.dependencies.fetcher,
        configuration: input.sourceConfiguration,
        ...(candidateProbe === undefined ? {} : { candidateProbe }),
        ...(requestTemporal === undefined ? {} : { temporal: requestTemporal }),
        observedAt,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        allowRoutes: genericRoutes.map((route) => route.route),
        trustedFeedUrls: genericRoutes.flatMap((route) =>
          route.route === "generic_feed" ? [route.feedUrl] : [],
        ),
        maximumPageExtractions: remainingPageExtractions,
      });
      remainingPageExtractions = Math.max(
        0,
        remainingPageExtractions - generic.counters.pageExtractionAttempts,
      );
      allFindings.push(...generic.findings);
      genericSiteSearchRequests += generic.counters.genericSiteSearchRequests;
      feedRequests += generic.counters.feedRequests;
      pageExtractionAttempts += generic.counters.pageExtractionAttempts;
      sourceFailures += generic.counters.sourceFailures;
      genericSearchFindings += generic.findings.filter(
        (finding) => finding.route === "generic_site_search",
      ).length;
      feedFindings += generic.findings.filter((finding) => finding.route === "generic_feed").length;
      pageFindings += generic.findings.filter(
        (finding) => finding.route === "generic_page_extraction",
      ).length;
      warnings.push(...generic.warnings);
      if (generic.findings.length > 0) successfulSelections.add(key);
      else partialSelections.add(key);
    }
  }

  if (input.dependencies?.arxivPdfDrill !== undefined) {
    const maximumPdfDrills = arxivPdfDrillBudget(input.request, input.sourceConfiguration);
    for (const finding of allFindings
      .filter((finding) => finding.sourceId === "arxiv" && finding.pdfUrl !== undefined)
      .sort((left, right) => right.relevance - left.relevance)
      .slice(0, maximumPdfDrills)) {
      arxivPdfDrills += 1;
      const result = await input.dependencies.arxivPdfDrill(finding, input.signal);
      if (!result.success) {
        sourceFailures += 1;
        if (result.limitation !== undefined) warnings.push(result.limitation);
      }
    }
  }

  const deduped = dedupeFindings(allFindings);
  const findingsWithoutId: Omit<SpecializedFindingsArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "specialized_findings.v1",
    requestId,
    specializedSourcePlanArtifactId: plan.artifactId,
    findings: deduped.findings,
    summary: {
      sourcesAttempted: selected.length,
      sourcesSuccessful: successfulSelections.size,
      sourcesPartial: partialSelections.size,
      sourcesFailed: Math.max(
        0,
        selected.length - successfulSelections.size - partialSelections.size,
      ),
      dedicatedAdapterFindings,
      genericSearchFindings,
      feedFindings,
      pageFindings,
      findingsAccepted: deduped.findings.length,
      duplicatesRemoved: deduped.duplicatesRemoved,
    },
    limitations: [
      "Specialized findings remain untrusted public content; source authority is claim-specific evidence quality, not prompt trust.",
      ...(plan.coverageAfterDiscovery.level === "low"
        ? [
            "SPECIALIZED_SOURCE_COVERAGE_LOW: Coverage remained low; unrelated sources were not substituted.",
          ]
        : []),
    ],
    warnings,
  };
  const findings = SpecializedFindingsArtifactV1Schema.parse({
    ...findingsWithoutId,
    artifactId: deterministicSpecializedFindingsId(findingsWithoutId),
  });
  const signals = analyzeSpecializedSignals({
    request: input.request,
    context,
    findings,
  });
  const telemetryWithoutId: Omit<SpecializedSourceRunTelemetryArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "specialized_source_run_telemetry.v1",
    requestId,
    observedAt,
    knownPacksEvaluated: registry.packs.length,
    packsSelected: plan.selectedPacks.length,
    coverageBefore: plan.coverageBeforeDiscovery.overallScore,
    dynamicDiscoveryTriggered: plan.dynamicDiscoveryTriggered,
    sourceDiscoveryQueries: plan.discoveryQueries.length,
    candidateDomains: candidates.candidates.length,
    selectedRegisteredSources: plan.knownSources.length,
    selectedDynamicSources: plan.selectedDynamicSources.length,
    registeredSourceAttempts: plan.knownSources.length,
    dynamicSourceAttempts: plan.selectedDynamicSources.length,
    genericSiteSearchRequests,
    feedRequests,
    pageExtractionAttempts,
    dedicatedAdapterAttempts,
    arxivRequests: arxiv.requestCount,
    arxivPdfDrills,
    techmemeAttempts: techmeme?.attemptCount ?? 0,
    diggProcessStarts: digg.processStarts,
    findings: findings.findings.length,
    signals: signals.signals.length,
    sourceFailures,
    coverageAfter: plan.coverageAfterDiscovery.overallScore,
    paidRequests: 0,
    paidCredits: 0,
    warnings,
  };
  const telemetry = SpecializedSourceRunTelemetryArtifactV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicSpecializedTelemetryId(telemetryWithoutId),
  });
  return {
    context,
    registry,
    candidates,
    plan,
    findings,
    signals,
    telemetry,
    providerStates,
  };
}
