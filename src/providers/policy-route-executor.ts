import type { LiveProviderConfiguration } from "../config/index.js";
import type {
  ProviderPolicyAttemptV1,
  ProviderPolicyQueryTraceV1,
  RawSearchResultV1,
  SearchExecutionPlanV1,
} from "../contracts/index.js";
import { evaluateUsefulCoverage } from "../coverage/index.js";
import { dedupeResults } from "../dedupe/index.js";
import {
  executeSearchPlan,
  type ExecutionErrorV1,
  type ExecutionRecordV1,
} from "../execution/index.js";
import { normalizeResult } from "../normalization/index.js";
import type { DiscoveryRunContext } from "../runner/discovery-run-context.js";
import { assertProviderAllowedByPolicy, type ProviderRoute } from "./provider-router.js";

export interface PolicyRouteExecutionResult {
  results: RawSearchResultV1[];
  records: ExecutionRecordV1[];
  errors: ExecutionErrorV1[];
  trace: ProviderPolicyQueryTraceV1;
  warnings: string[];
  unavailableProviders: string[];
}

function coverage(input: {
  results: RawSearchResultV1[];
  plan: SearchExecutionPlanV1;
  configuration: LiveProviderConfiguration;
}) {
  const deduped = dedupeResults(input.results.map(normalizeResult));
  return evaluateUsefulCoverage({
    rawResultCount: input.results.length,
    results: deduped.results,
    query: input.plan.query,
    thresholds: input.configuration.usefulCoverage,
  });
}

function traceAttempt(input: {
  providerId: string;
  order: number;
  attempted: boolean;
  paid: boolean;
  outcome: ProviderPolicyAttemptV1["outcome"];
  cumulativeResults: RawSearchResultV1[];
  plan: SearchExecutionPlanV1;
  configuration: LiveProviderConfiguration;
  skippedReason?: string;
  safeFailureCode?: string;
}): ProviderPolicyAttemptV1 {
  const decision = coverage({
    results: input.cumulativeResults,
    plan: input.plan,
    configuration: input.configuration,
  });
  return {
    providerId: input.providerId,
    order: input.order,
    attempted: input.attempted,
    ...(input.skippedReason === undefined ? {} : { skippedReason: input.skippedReason }),
    outcome: input.outcome,
    acceptedResults: decision.metrics.acceptedResults,
    uniqueDomains: decision.metrics.uniqueDomains,
    duplicateRatio: decision.metrics.duplicateRatio,
    paid: input.paid,
    ...(input.safeFailureCode === undefined ? {} : { safeFailureCode: input.safeFailureCode }),
  };
}

export async function executePolicyRoute(input: {
  plan: SearchExecutionPlanV1;
  route: ProviderRoute;
  context: DiscoveryRunContext;
  configuration: LiveProviderConfiguration;
}): Promise<PolicyRouteExecutionResult> {
  const results: RawSearchResultV1[] = [];
  const records: ExecutionRecordV1[] = [];
  const errors: ExecutionErrorV1[] = [];
  const attempts: ProviderPolicyAttemptV1[] = [];
  const warnings: string[] = [];
  const unavailableProviders: string[] = [];
  let order = 0;
  let freeProviderSucceeded = false;
  let freeCoverage = coverage({ results, plan: input.plan, configuration: input.configuration });

  for (const providerId of input.route.freeProviderOrder) {
    order += 1;
    const provider = input.route.freeProviders.find((candidate) => candidate.id === providerId);
    if (provider === undefined) {
      unavailableProviders.push(providerId);
      attempts.push(
        traceAttempt({
          providerId,
          order,
          attempted: false,
          paid: false,
          outcome: "failed",
          cumulativeResults: results,
          plan: input.plan,
          configuration: input.configuration,
          skippedReason:
            providerId === "searxng_search"
              ? "SearXNG is unconfigured or incompatible with this plan."
              : "Provider is disabled, unavailable, or incompatible with this plan.",
          safeFailureCode: "PROVIDER_UNCONFIGURED",
        }),
      );
      continue;
    }
    assertProviderAllowedByPolicy(provider, input.configuration);
    const batch = await executeSearchPlan({
      executionId: input.context.idGenerator.next("execution"),
      plan: input.plan,
      provider,
      now: () => input.context.clock.now(),
      ...(input.context.signal === undefined ? {} : { signal: input.context.signal }),
      ...(input.context.liveExecutions === undefined
        ? {}
        : { liveExecutions: input.context.liveExecutions }),
    });
    results.push(...batch.results);
    records.push(...batch.records);
    errors.push(...batch.errors);
    const record = batch.records[0];
    if (record?.success) freeProviderSucceeded = true;
    if (record && !record.success) unavailableProviders.push(provider.id);
    freeCoverage = coverage({ results, plan: input.plan, configuration: input.configuration });
    const errorCode = record?.error?.code;
    attempts.push(
      traceAttempt({
        providerId,
        order,
        attempted: true,
        paid: false,
        outcome:
          record?.success !== true
            ? errorCode === "LIVE_PROVIDER_BUDGET_EXHAUSTED"
              ? "budget_exhausted"
              : "failed"
            : batch.results.length === 0
              ? "zero_results"
              : freeCoverage.sufficient
                ? "success"
                : "insufficient_coverage",
        cumulativeResults: results,
        plan: input.plan,
        configuration: input.configuration,
        ...(errorCode === undefined ? {} : { safeFailureCode: errorCode }),
      }),
    );
    if (freeCoverage.sufficient) {
      return {
        results,
        records,
        errors,
        warnings,
        unavailableProviders,
        trace: {
          queryId: input.plan.id,
          sourceZone: input.plan.sourceZone,
          searchMethod: input.plan.searchMethod,
          attempts,
          finalDecision: "sufficient_free_coverage",
        },
      };
    }
  }

  const freeFailureReason =
    freeCoverage.reasons.length === 0
      ? "Free providers did not produce useful coverage."
      : freeCoverage.reasons.join(" ");
  if (input.configuration.policy === "free_only") {
    if (!freeProviderSucceeded) {
      warnings.push(
        "FREE_SEARCH_QUERY_ALL_PROVIDERS_FAILED: No free provider completed this query.",
      );
      return {
        results,
        records,
        errors,
        warnings,
        unavailableProviders,
        trace: {
          queryId: input.plan.id,
          sourceZone: input.plan.sourceZone,
          searchMethod: input.plan.searchMethod,
          attempts,
          finalDecision: "all_providers_failed",
        },
      };
    }
    warnings.push(`FREE_SEARCH_COVERAGE_INSUFFICIENT: ${freeFailureReason}`);
    return {
      results,
      records,
      errors,
      warnings,
      unavailableProviders,
      trace: {
        queryId: input.plan.id,
        sourceZone: input.plan.sourceZone,
        searchMethod: input.plan.searchMethod,
        attempts,
        finalDecision: "incomplete_free_coverage",
      },
    };
  }

  let paidProviderSucceeded = false;
  for (const providerId of input.route.paidProviderOrder) {
    order += 1;
    const provider = input.route.paidProviders.find((candidate) => candidate.id === providerId);
    if (provider === undefined) {
      attempts.push(
        traceAttempt({
          providerId,
          order,
          attempted: false,
          paid: true,
          outcome: "failed",
          cumulativeResults: results,
          plan: input.plan,
          configuration: input.configuration,
          skippedReason: "Paid provider is disabled, unconfigured, or incompatible with this plan.",
          safeFailureCode: "PROVIDER_UNCONFIGURED",
        }),
      );
      continue;
    }
    assertProviderAllowedByPolicy(provider, input.configuration);
    const batch = await executeSearchPlan({
      executionId: input.context.idGenerator.next("execution"),
      plan: input.plan,
      provider,
      now: () => input.context.clock.now(),
      ...(input.context.signal === undefined ? {} : { signal: input.context.signal }),
      ...(input.context.liveExecutions === undefined
        ? {}
        : { liveExecutions: input.context.liveExecutions }),
    });
    results.push(...batch.results);
    records.push(...batch.records);
    errors.push(...batch.errors);
    const record = batch.records[0];
    if (record?.success) paidProviderSucceeded = true;
    if (record && !record.success) unavailableProviders.push(provider.id);
    const combinedCoverage = coverage({
      results,
      plan: input.plan,
      configuration: input.configuration,
    });
    attempts.push(
      traceAttempt({
        providerId,
        order,
        attempted: true,
        paid: true,
        outcome:
          record?.success !== true
            ? record?.error?.code === "LIVE_PROVIDER_BUDGET_EXHAUSTED"
              ? "budget_exhausted"
              : "failed"
            : batch.results.length === 0
              ? "zero_results"
              : "success",
        cumulativeResults: results,
        plan: input.plan,
        configuration: input.configuration,
        ...(record?.error?.code === undefined ? {} : { safeFailureCode: record.error.code }),
      }),
    );
    if (
      input.configuration.broadProviderStrategy !== "fanout" &&
      record?.success === true &&
      batch.results.length > 0
    ) {
      break;
    }
    if (combinedCoverage.sufficient && input.configuration.broadProviderStrategy !== "fanout")
      break;
  }

  if (!paidProviderSucceeded) {
    if (!freeProviderSucceeded) {
      warnings.push(
        "LIVE_DISCOVERY_QUERY_ALL_PROVIDERS_FAILED: Free and paid providers failed for this query.",
      );
      return {
        results,
        records,
        errors,
        warnings,
        unavailableProviders,
        trace: {
          queryId: input.plan.id,
          sourceZone: input.plan.sourceZone,
          searchMethod: input.plan.searchMethod,
          attempts,
          finalDecision: "all_providers_failed",
          paidFallbackReason: freeFailureReason,
        },
      };
    }
    warnings.push(`PAID_FALLBACK_FAILED: ${freeFailureReason}`);
    return {
      results,
      records,
      errors,
      warnings,
      unavailableProviders,
      trace: {
        queryId: input.plan.id,
        sourceZone: input.plan.sourceZone,
        searchMethod: input.plan.searchMethod,
        attempts,
        finalDecision: "incomplete_free_coverage",
        paidFallbackReason: freeFailureReason,
      },
    };
  }

  return {
    results,
    records,
    errors,
    warnings,
    unavailableProviders,
    trace: {
      queryId: input.plan.id,
      sourceZone: input.plan.sourceZone,
      searchMethod: input.plan.searchMethod,
      attempts,
      finalDecision: "paid_fallback_used",
      paidFallbackReason: freeFailureReason,
    },
  };
}
