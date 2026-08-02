import type { RawSearchResultV1 } from "../../contracts/index.js";
import type { LiveProviderExecutionStore } from "../../execution/index.js";
import { ProviderHttpError, safeErrorMessage } from "../../http/index.js";
import type { DiscoveryProvider } from "../discovery-provider.js";
import type { ProviderCapabilityV1 } from "../provider-capability.js";
import { ProviderError } from "../provider-error.js";
import type { BraveClient } from "./brave-client.js";
import { normalizeBraveResults } from "./brave-normalizer.js";

export class BraveWebSearchProvider implements DiscoveryProvider {
  readonly id = "brave_web_search";
  readonly category = "paid" as const;
  readonly capabilities: ProviderCapabilityV1 = {
    providerId: this.id,
    searchMethods: ["keyword_search", "site_search", "website_fetch"],
    sourceZones: [
      "general_web",
      "search_results",
      "company_websites",
      "industry_publications",
      "news_media",
    ],
    supportsFreshnessFilter: false,
    supportsGeoFilter: true,
    supportsLanguageFilter: true,
    supportsPagination: false,
    supportsMonitoring: false,
    supportsStructuredData: true,
    estimatedCostPerRequest: 0,
    riskLevel: "low" as const,
  };

  constructor(
    private readonly client: BraveClient,
    private readonly executions: LiveProviderExecutionStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async search(input: Parameters<DiscoveryProvider["search"]>[0]): Promise<RawSearchResultV1[]> {
    const startedAt = this.now();
    try {
      const result = await this.client.search(input.plan, input.signal);
      const normalized = normalizeBraveResults(result.response, input.plan, this.now());
      const completedAt = this.now();
      this.executions.record({
        providerId: "brave_web_search",
        queryId: input.plan.id,
        sourceZone: input.plan.sourceZone,
        searchMethod: input.plan.searchMethod,
        operation: "search",
        startedAt,
        completedAt,
        durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        attempts: result.attempts,
        statusCode: result.statusCode,
        resultsReceived: result.response.web?.results.length ?? 0,
        resultsAccepted: normalized.length,
        rateLimited: result.rateLimited,
        success: true,
        providerUsage: { braveRequests: result.attempts },
      });
      return normalized;
    } catch (error) {
      const completedAt = this.now();
      const httpError = error instanceof ProviderHttpError ? error : undefined;
      this.executions.record({
        providerId: "brave_web_search",
        queryId: input.plan.id,
        sourceZone: input.plan.sourceZone,
        searchMethod: input.plan.searchMethod,
        operation: "search",
        startedAt,
        completedAt,
        durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        attempts: httpError?.details.attempts ?? 0,
        ...(httpError?.details.statusCode === undefined
          ? {}
          : { statusCode: httpError.details.statusCode }),
        resultsReceived: 0,
        resultsAccepted: 0,
        rateLimited: httpError?.details.rateLimited ?? false,
        success: false,
        errorCode:
          error instanceof ProviderError || error instanceof ProviderHttpError
            ? error.code
            : "BRAVE_FAILURE",
        safeErrorMessage: safeErrorMessage(error),
      });
      throw new ProviderError(
        error instanceof ProviderError || error instanceof ProviderHttpError
          ? error.code
          : "BRAVE_FAILURE",
        safeErrorMessage(error),
        this.id,
      );
    }
  }
}
