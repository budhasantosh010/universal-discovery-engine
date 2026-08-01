import {
  SearchResultsArtifactV2Schema,
  type ProviderBreakdownV2,
  type RawSearchResultV1,
  type SearchResultsArtifactV2,
} from "../contracts/index.js";
import { buildCoverageReport } from "../coverage/index.js";
import { dedupeResults } from "../dedupe/index.js";
import { loadDomainPacks, mergeDomainPacks } from "../domain/index.js";
import { executeSearchPlan, type ExecutionRecordV1 } from "../execution/index.js";
import { normalizeResult } from "../normalization/index.js";
import { buildSearchPlans } from "../planning/index.js";
import { ProviderError, selectProvider } from "../providers/index.js";
import { compileDiscoveryRequest } from "../request/index.js";
import { filterSourceAtlas } from "../sources/index.js";
import type { DiscoveryRunContext } from "./discovery-run-context.js";
import type { DiscoveryRunResult } from "./discovery-run-result.js";

function buildProviderBreakdown(records: ExecutionRecordV1[]): ProviderBreakdownV2[] {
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
  return [...rows.values()].sort(
    (left, right) =>
      left.providerId.localeCompare(right.providerId) ||
      left.sourceZone.localeCompare(right.sourceZone) ||
      left.searchMethod.localeCompare(right.searchMethod),
  );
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
  const availableSourceZones = [...new Set(relevantAtlas.map((entry) => entry.sourceZone))];
  const planBuild = buildSearchPlans(ir, domainContext, availableSourceZones);
  const rawResults: RawSearchResultV1[] = [];
  const executionRecords: ExecutionRecordV1[] = [];
  const warnings = [...domainContext.warnings];
  const providersUnavailable: string[] = [];

  for (const plan of planBuild.plans) {
    try {
      const provider = selectProvider(plan, context.providers);
      const batch = await executeSearchPlan({
        executionId: context.idGenerator.next("execution"),
        plan,
        provider,
        now: () => context.clock.now(),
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
  }

  const normalized = rawResults.map(normalizeResult);
  const deduped = dedupeResults(normalized);
  const completedAt = context.clock.now();
  const providersUsed = [
    ...new Set(
      executionRecords
        .map((record) => record.providerId)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const coverage = buildCoverageReport({
    plans: planBuild.plans,
    executionRecords,
    providersUnavailable,
    preSkippedSourceZones: planBuild.skippedSourceZones,
  });
  if (relevantAtlas.length === 0) {
    warnings.push("No fictional Source Atlas entry matched the compiled domain context.");
  }
  warnings.push("Fixture data only. No live public source was queried.");

  const artifact: SearchResultsArtifactV2 = {
    schemaVersion: "2.0",
    artifactKind: "search_results.v2",
    requestId: ir.request.requestId,
    discoveryGoal: ir.request.goal,
    discoveryMode: ir.request.discoveryMode,
    domainPackIds: domainContext.packIds,
    summary: {
      queriesPlanned: planBuild.plans.length,
      queriesExecuted: executionRecords.length,
      providersUsed,
      rawResults: rawResults.length,
      dedupedResults: deduped.results.length,
      paidCreditsUsed: executionRecords.reduce((sum, record) => sum + record.estimatedCost, 0),
      startedAt,
      completedAt,
    },
    providerBreakdown: buildProviderBreakdown(executionRecords),
    results: deduped.results,
    coverage,
    warnings: [...new Set(warnings)],
  };

  return {
    artifact: SearchResultsArtifactV2Schema.parse(artifact),
    executions: executionRecords,
    duplicateGroups: deduped.groups.filter((group) => group.duplicateCount > 0).length,
    skippedTemplates: planBuild.skippedTemplates.length,
  };
}
