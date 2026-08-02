import type { RawSearchResultV1 } from "../../contracts/index.js";
import type { LiveProviderExecutionStore } from "../../execution/index.js";
import { ProviderHttpError, safeErrorMessage } from "../../http/index.js";
import type { DiscoveryProvider } from "../discovery-provider.js";
import type { ProviderCapabilityV1 } from "../provider-capability.js";
import { ProviderError } from "../provider-error.js";
import type { TavilyClient } from "./tavily-client.js";
import { normalizeTavilyResults } from "./tavily-normalizer.js";

export class TavilySearchProvider implements DiscoveryProvider {
  readonly id = "tavily_search";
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
    supportsFreshnessFilter: true,
    supportsGeoFilter: true,
    supportsLanguageFilter: false,
    supportsPagination: false,
    supportsMonitoring: false,
    supportsStructuredData: true,
    estimatedCostPerRequest: 1,
    riskLevel: "low" as const,
  };

  constructor(
    private readonly client: TavilyClient,
    private readonly executions: LiveProviderExecutionStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async search(input: Parameters<DiscoveryProvider["search"]>[0]): Promise<RawSearchResultV1[]> {
    const startedAt = this.now();
    try {
      const result = await this.client.search(input.plan, input.signal);
      const normalized = normalizeTavilyResults(result.response, input.plan, this.now());
      const credits = result.response.usage?.credits;
      if (credits === undefined) {
        this.executions.warning(
          "Tavily did not return usage credits; paidCreditsUsed excludes this request.",
        );
      }
      const completedAt = this.now();
      this.executions.record({
        providerId: "tavily_search",
        queryId: input.plan.id,
        sourceZone: input.plan.sourceZone,
        searchMethod: input.plan.searchMethod,
        operation: "search",
        startedAt,
        completedAt,
        durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        attempts: result.attempts,
        statusCode: result.statusCode,
        resultsReceived: result.response.results.length,
        resultsAccepted: normalized.length,
        rateLimited: result.rateLimited,
        success: true,
        ...(credits === undefined ? {} : { providerUsage: { tavilyCredits: credits } }),
      });
      return normalized;
    } catch (error) {
      const completedAt = this.now();
      const httpError = error instanceof ProviderHttpError ? error : undefined;
      this.executions.record({
        providerId: "tavily_search",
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
            : "TAVILY_FAILURE",
        safeErrorMessage: safeErrorMessage(error),
      });
      throw new ProviderError(
        error instanceof ProviderError || error instanceof ProviderHttpError
          ? error.code
          : "TAVILY_FAILURE",
        safeErrorMessage(error),
        this.id,
      );
    }
  }
}
