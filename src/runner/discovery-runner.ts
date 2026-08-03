import {
  ProviderPolicyTraceV1Schema,
  SearchResultsArtifactV2Schema,
  type ProviderBreakdownV2,
  type ProviderCategory,
  type ProviderPolicyAttemptV1,
  type ProviderPolicyQueryTraceV1,
  type RawSearchResultV1,
  type SearchResultsArtifactV2,
  type SourceZone,
} from "../contracts/index.js";
import { buildCoverageReport } from "../coverage/index.js";
import { dedupeResults } from "../dedupe/index.js";
import { loadDomainPacks, mergeDomainPacks } from "../domain/index.js";
import {
  executeSearchPlan,
  type ExecutionRecordV1,
  type LiveProviderExecutionRecordV1,
} from "../execution/index.js";
import { normalizeResult } from "../normalization/index.js";
import { buildSearchPlans } from "../planning/index.js";
import {
  assertProviderAllowedByPolicy,
  executePolicyRoute,
  ProviderError,
  routeProviders,
  selectProvider,
} from "../providers/index.js";
import { compileDiscoveryRequest } from "../request/index.js";
import { filterSourceAtlas } from "../sources/index.js";
import type { DiscoveryRunContext } from "./discovery-run-context.js";
import type { DiscoveryRunResult } from "./discovery-run-result.js";

function categoryForProvider(providerId: string): ProviderCategory {
  if (
    providerId === "hacker_news_algolia" ||
    providerId === "hacker_news_firebase" ||
    providerId === "searxng_search" ||
    providerId === "duckduckgo_html_search" ||
    providerId === "startpage_html_search"
  ) {
    return "free";
  }
  if (providerId === "tavily_search" || providerId === "brave_web_search") return "paid";
  return "fixture";
}

function buildProviderBreakdown(
  records: ExecutionRecordV1[],
  liveRecords: LiveProviderExecutionRecordV1[],
): ProviderBreakdownV2[] {
  const rows = new Map<string, ProviderBreakdownV2>();
  for (const record of records) {
    if (!record.providerId || !record.providerCategory) continue;
    const key = `${record.providerId}:${record.sourceZone}:${record.searchMethod}`;
    const row = rows.get(key) ?? {
      providerId: record.providerId,
      providerCategory: record.providerCategory,
      sourceZone: record.sourceZone,
      searchMethod: record.searchMethod,
      queriesExecuted: 0,
      resultsReturned: 0,
      errors: 0,
    };
    row.queriesExecuted += 1;
    row.resultsReturned += record.resultCount;
    if (!record.success) row.errors += 1;
    rows.set(key, row);
  }

  for (const record of liveRecords.filter((entry) => entry.operation === "item_enrichment")) {
    const key = `${record.providerId}:${record.sourceZone}:${record.searchMethod}`;
    const row = rows.get(key) ?? {
      providerId: record.providerId,
      providerCategory: categoryForProvider(record.providerId),
      sourceZone: record.sourceZone,
      searchMethod: record.searchMethod,
      queriesExecuted: 0,
      resultsReturned: 0,
      errors: 0,
    };
    row.queriesExecuted += 1;
    row.resultsReturned += record.resultsAccepted;
    if (!record.success) row.errors += 1;
    rows.set(key, row);
  }

  return [...rows.values()].sort(
    (left, right) =>
      left.providerId.localeCompare(right.providerId) ||
      left.sourceZone.localeCompare(right.sourceZone) ||
      left.searchMethod.localeCompare(right.searchMethod),
  );
}

function liveAvailableSourceZones(context: DiscoveryRunContext): SourceZone[] {
  return [
    ...new Set(context.providers.list().flatMap((provider) => provider.capabilities.sourceZones)),
  ];
}

function directAttempt(input: {
  providerId: string;
  order: number;
  paid: boolean;
  record: ExecutionRecordV1 | undefined;
}): ProviderPolicyAttemptV1 {
  const success = input.record?.success === true;
  return {
    providerId: input.providerId,
    order: input.order,
    attempted: true,
    outcome:
      success && (input.record?.resultCount ?? 0) > 0
        ? "success"
        : success
          ? "zero_results"
          : input.record?.error?.code === "LIVE_PROVIDER_BUDGET_EXHAUSTED"
            ? "budget_exhausted"
            : "failed",
    acceptedResults: input.record?.resultCount ?? 0,
    uniqueDomains: 0,
    duplicateRatio: 0,
    paid: input.paid,
    ...(input.record?.error?.code === undefined
      ? {}
      : { safeFailureCode: input.record.error.code }),
  };
}

export async function runDiscovery(
  input: unknown,
  context: DiscoveryRunContext,
): Promise<DiscoveryRunResult> {
  const startedAt = context.clock.now();
  const ir = compileDiscoveryRequest(input);
  const packs = loadDomainPacks(ir.request.domainPackIds, context.domainPacks);
  const domainContext = mergeDomainPacks(packs);
  const relevantAtlas = filterSourceAtlas(
    context.sourceAtlas.list(),
    domainContext.packIds,
    domainContext.preferredSourceZones,
  );
  const liveMode = context.providerMode === "live_search";
  if (liveMode && context.liveConfiguration === undefined) {
    throw new ProviderError(
      "LIVE_PROVIDER_CONFIGURATION_MISSING",
      "Live discovery requires validated provider configuration.",
    );
  }
  const availableSourceZones = liveMode
    ? liveAvailableSourceZones(context)
    : ([...new Set(relevantAtlas.map((entry) => entry.sourceZone))] as SourceZone[]);
  const planBuild = buildSearchPlans(ir, domainContext, availableSourceZones);
  const plans = liveMode
    ? planBuild.plans.slice(0, context.liveConfiguration?.budgets.maximumQueriesPerRun ?? 0)
    : planBuild.plans;
  const rawResults: RawSearchResultV1[] = [];
  const executionRecords: ExecutionRecordV1[] = [];
  const warnings = [...domainContext.warnings];
  const providersUnavailable: string[] = [];
  const policyQueries: ProviderPolicyQueryTraceV1[] = [];

  for (const plan of plans) {
    if (!liveMode) {
      try {
        const provider = selectProvider(plan, context.providers);
        const batch = await executeSearchPlan({
          executionId: context.idGenerator.next("execution"),
          plan,
          provider,
          now: () => context.clock.now(),
          ...(context.signal === undefined ? {} : { signal: context.signal }),
        });
        rawResults.push(...batch.results);
        executionRecords.push(...batch.records);
        warnings.push(...batch.errors.map((error) => `${error.code}: ${error.message}`));
      } catch (error) {
        const providerError =
          error instanceof ProviderError
            ? error
            : new ProviderError(
                "PROVIDER_FAILURE",
                error instanceof Error ? error.message : String(error),
              );
        providersUnavailable.push(`${plan.sourceZone}/${plan.searchMethod}`);
        warnings.push(`${providerError.code}: ${providerError.message}`);
      }
      continue;
    }

    const liveConfiguration = context.liveConfiguration;
    if (liveConfiguration === undefined) {
      throw new ProviderError(
        "LIVE_PROVIDER_CONFIGURATION_MISSING",
        "Live discovery requires validated provider configuration.",
      );
    }
    const route = routeProviders(plan, context.providers, liveConfiguration);
    if (route.behavior === "policy") {
      const policyResult = await executePolicyRoute({
        plan,
        route,
        context,
        configuration: liveConfiguration,
      });
      rawResults.push(...policyResult.results);
      executionRecords.push(...policyResult.records);
      warnings.push(
        ...policyResult.errors.map((error) => `${error.code}: ${error.message}`),
        ...policyResult.warnings,
      );
      providersUnavailable.push(...policyResult.unavailableProviders);
      policyQueries.push(policyResult.trace);
      continue;
    }

    if (route.providers.length === 0) {
      providersUnavailable.push(`${plan.sourceZone}/${plan.searchMethod}`);
      warnings.push(
        `NO_COMPATIBLE_PROVIDER: No configured C1-HF live provider supports ${plan.sourceZone}/${plan.searchMethod}.`,
      );
      policyQueries.push({
        queryId: plan.id,
        sourceZone: plan.sourceZone,
        searchMethod: plan.searchMethod,
        attempts: [],
        finalDecision: "all_providers_failed",
      });
      continue;
    }

    const directAttempts: ProviderPolicyAttemptV1[] = [];
    let directOrder = 0;
    let directSuccess = false;
    for (const provider of route.providers) {
      directOrder += 1;
      assertProviderAllowedByPolicy(provider, liveConfiguration);
      const batch = await executeSearchPlan({
        executionId: context.idGenerator.next("execution"),
        plan,
        provider,
        now: () => context.clock.now(),
        ...(context.signal === undefined ? {} : { signal: context.signal }),
        ...(context.liveExecutions === undefined ? {} : { liveExecutions: context.liveExecutions }),
      });
      rawResults.push(...batch.results);
      executionRecords.push(...batch.records);
      warnings.push(...batch.errors.map((error) => `${error.code}: ${error.message}`));
      const record = batch.records[0];
      if (record?.success) directSuccess = true;
      if (record && !record.success) providersUnavailable.push(provider.id);
      directAttempts.push(
        directAttempt({
          providerId: provider.id,
          order: directOrder,
          paid: provider.category === "paid",
          record,
        }),
      );

      if (route.behavior === "single") break;
      if (
        route.behavior === "fallback" &&
        record?.success === true &&
        batch.results.length >= route.minimumUsefulResults
      ) {
        break;
      }
    }
    policyQueries.push({
      queryId: plan.id,
      sourceZone: plan.sourceZone,
      searchMethod: plan.searchMethod,
      attempts: directAttempts,
      finalDecision:
        liveConfiguration.policy === "paid_deep"
          ? directSuccess
            ? "paid_fallback_used"
            : "all_providers_failed"
          : directSuccess
            ? "sufficient_free_coverage"
            : "all_providers_failed",
      ...(liveConfiguration.policy === "paid_deep"
        ? { paidFallbackReason: "paid_deep permits immediate paid-provider execution." }
        : {}),
    });
  }

  if (liveMode) {
    const successful = executionRecords.some((record) => record.success);
    if (executionRecords.length === 0 || !successful) {
      throw new ProviderError(
        context.liveConfiguration?.policy === "free_only"
          ? "FREE_SEARCH_ALL_PROVIDERS_FAILED"
          : "LIVE_DISCOVERY_ALL_PROVIDERS_FAILED",
        "All selected live discovery providers failed or no configured provider could execute a planned query.",
      );
    }
  }

  const normalized = rawResults.map(normalizeResult);
  const deduped = dedupeResults(normalized);
  const completedAt = context.clock.now();
  const providerExecutions = context.liveExecutions?.list() ?? [];
  const providersUsed = [
    ...new Set([
      ...executionRecords
        .filter((record) => record.success)
        .map((record) => record.providerId)
        .filter((value): value is string => Boolean(value)),
      ...providerExecutions.filter((record) => record.success).map((record) => record.providerId),
    ]),
  ];
  const coverageBase = buildCoverageReport({
    plans,
    executionRecords,
    providersUnavailable,
    providerMode: context.providerMode,
    preSkippedSourceZones: planBuild.skippedSourceZones,
  });
  const coverage = { ...coverageBase, providersUsed };

  if (!liveMode && relevantAtlas.length === 0) {
    warnings.push("No fictional Source Atlas entry matched the compiled domain context.");
  }
  if (liveMode) {
    warnings.push(...(context.liveExecutions?.warnings() ?? []));
    warnings.push(
      "Live search snippets were retrieved. Full pages were not crawled or deeply extracted.",
    );
    warnings.push("Identity and contact verification were not performed.");
    if (executionRecords.some((record) => !record.success)) {
      warnings.push("Live discovery completed with partial provider coverage.");
    }
    if (executionRecords.some((record) => record.providerId === "brave_web_search")) {
      warnings.push(
        "Brave request usage is retained in internal provider telemetry and is not reinterpreted as Tavily credits.",
      );
    }
    if (context.liveConfiguration?.policy === "free_only") {
      warnings.push("Free-only policy blocked Tavily and Brave before provider execution.");
    }
  } else {
    warnings.push("Fixture data only. No live public source was queried.");
  }

  const queriesExecuted = new Set(executionRecords.map((record) => record.planId)).size;
  const artifact: SearchResultsArtifactV2 = {
    schemaVersion: "2.0",
    artifactKind: "search_results.v2",
    requestId: ir.request.requestId,
    discoveryGoal: ir.request.goal,
    discoveryMode: ir.request.discoveryMode,
    domainPackIds: domainContext.packIds,
    summary: {
      queriesPlanned: plans.length,
      queriesExecuted,
      providersUsed,
      rawResults: rawResults.length,
      dedupedResults: deduped.results.length,
      paidCreditsUsed: executionRecords.reduce((sum, record) => sum + record.estimatedCost, 0),
      startedAt,
      completedAt,
    },
    providerBreakdown: buildProviderBreakdown(executionRecords, providerExecutions),
    results: deduped.results,
    coverage,
    warnings: [...new Set(warnings)],
  };

  const policyTrace = liveMode
    ? ProviderPolicyTraceV1Schema.parse({
        schemaVersion: "1.0",
        artifactKind: "provider_policy_trace.v1",
        requestId: ir.request.requestId,
        providerPolicy: context.liveConfiguration?.policy ?? "free_only",
        queries: policyQueries,
        paidProviderAttempted: policyQueries.some((query) =>
          query.attempts.some((attempt) => attempt.paid && attempt.attempted),
        ),
        paidFallbackUsed: policyQueries.some(
          (query) =>
            query.finalDecision === "paid_fallback_used" &&
            context.liveConfiguration?.policy === "balanced",
        ),
        warnings: [
          ...new Set(warnings.filter((warning) => /coverage|provider|policy/i.test(warning))),
        ],
      })
    : undefined;

  return {
    artifact: SearchResultsArtifactV2Schema.parse(artifact),
    executions: executionRecords,
    providerExecutions,
    ...(policyTrace === undefined ? {} : { policyTrace }),
    duplicateGroups: deduped.groups.filter((group) => group.duplicateCount > 0).length,
    skippedTemplates: planBuild.skippedTemplates.length,
  };
}
