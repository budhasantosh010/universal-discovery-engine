import {
  RawSearchResultV1Schema,
  type RawSearchResultV1,
  type SearchExecutionPlanV1,
} from "../contracts/index.js";
import { LIVE_PROVIDER_IDS, type LiveProviderId } from "../config/index.js";
import type { DiscoveryProvider } from "../providers/index.js";
import { ProviderError } from "../providers/index.js";
import type { ExecutionErrorV1 } from "./execution-error.js";
import type { ExecutionRecordV1 } from "./execution-record.js";
import type { LiveProviderExecutionStore } from "./live-provider-execution-store.js";

export interface ExecutionBatchResult {
  results: RawSearchResultV1[];
  records: ExecutionRecordV1[];
  errors: ExecutionErrorV1[];
}

function liveProviderId(value: string): value is LiveProviderId {
  return LIVE_PROVIDER_IDS.includes(value as LiveProviderId);
}

export async function executeSearchPlan(input: {
  executionId: string;
  plan: SearchExecutionPlanV1;
  provider: DiscoveryProvider;
  now: () => string;
  signal?: AbortSignal;
  liveExecutions?: LiveProviderExecutionStore;
}): Promise<ExecutionBatchResult> {
  const startedAt = input.now();
  try {
    const raw = await input.provider.search({
      plan: input.plan,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    const results = raw.map((result) => {
      const parsed = RawSearchResultV1Schema.safeParse(result);
      if (!parsed.success) {
        throw new ProviderError(
          "MALFORMED_PROVIDER_RESULT",
          `Provider ${input.provider.id} returned malformed result: ${parsed.error.message}`,
          input.provider.id,
        );
      }
      return parsed.data;
    });
    const completedAt = input.now();
    const telemetry = liveProviderId(input.provider.id)
      ? input.liveExecutions?.latest(input.provider.id, input.plan.id)
      : undefined;
    const estimatedCost =
      telemetry === undefined
        ? (input.provider.capabilities.estimatedCostPerRequest ?? 0)
        : (telemetry.providerUsage?.tavilyCredits ?? 0);
    return {
      results,
      records: [
        {
          executionId: input.executionId,
          planId: input.plan.id,
          providerId: input.provider.id,
          providerCategory: input.provider.category,
          sourceZone: input.plan.sourceZone,
          searchMethod: input.plan.searchMethod,
          query: input.plan.query,
          startedAt,
          completedAt,
          success: true,
          resultCount: results.length,
          estimatedCost,
          ...(telemetry === undefined
            ? {}
            : {
                attempts: telemetry.attempts,
                ...(telemetry.statusCode === undefined ? {} : { statusCode: telemetry.statusCode }),
                rateLimited: telemetry.rateLimited,
                ...(telemetry.providerUsage === undefined
                  ? {}
                  : { providerUsage: telemetry.providerUsage }),
              }),
        },
      ],
      errors: [],
    };
  } catch (error) {
    const completedAt = input.now();
    const providerError =
      error instanceof ProviderError
        ? error
        : new ProviderError(
            "PROVIDER_FAILURE",
            error instanceof Error ? error.message : String(error),
            input.provider.id,
          );
    const telemetry = liveProviderId(input.provider.id)
      ? input.liveExecutions?.latest(input.provider.id, input.plan.id)
      : undefined;
    return {
      results: [],
      records: [
        {
          executionId: input.executionId,
          planId: input.plan.id,
          providerId: input.provider.id,
          providerCategory: input.provider.category,
          sourceZone: input.plan.sourceZone,
          searchMethod: input.plan.searchMethod,
          query: input.plan.query,
          startedAt,
          completedAt,
          success: false,
          resultCount: 0,
          estimatedCost: 0,
          ...(telemetry === undefined
            ? {}
            : {
                attempts: telemetry.attempts,
                ...(telemetry.statusCode === undefined ? {} : { statusCode: telemetry.statusCode }),
                rateLimited: telemetry.rateLimited,
                ...(telemetry.providerUsage === undefined
                  ? {}
                  : { providerUsage: telemetry.providerUsage }),
              }),
          error: { code: providerError.code, message: providerError.message },
        },
      ],
      errors: [
        {
          executionId: input.executionId,
          planId: input.plan.id,
          providerId: input.provider.id,
          code: providerError.code,
          message: providerError.message,
        },
      ],
    };
  }
}
