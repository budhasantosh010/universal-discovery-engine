import type { RawSearchResultV1 } from "../../contracts/index.js";
import type { LiveProviderExecutionStore } from "../../execution/index.js";
import { ProviderHttpError, safeErrorMessage } from "../../http/index.js";
import type { DiscoveryProvider } from "../discovery-provider.js";
import { mappedProviderErrorCode } from "../free-search/index.js";
import type { ProviderCapabilityV1 } from "../provider-capability.js";
import { ProviderError } from "../provider-error.js";
import type { SearxngClient } from "./searxng-client.js";
import { normalizeSearxngResults } from "./searxng-normalizer.js";

export class SearxngSearchProvider implements DiscoveryProvider {
  readonly id = "searxng_search";
  readonly category = "free" as const;
  readonly capabilities: ProviderCapabilityV1 = {
    providerId: this.id,
    searchMethods: ["keyword_search", "site_search", "public_api"],
    sourceZones: [
      "general_web",
      "search_results",
      "company_websites",
      "industry_publications",
      "news_media",
    ],
    supportsFreshnessFilter: true,
    supportsGeoFilter: false,
    supportsLanguageFilter: true,
    supportsPagination: false,
    supportsMonitoring: false,
    supportsStructuredData: true,
    riskLevel: "low",
  };

  constructor(
    private readonly client: SearxngClient,
    private readonly maximumResults: number,
    private readonly executions: LiveProviderExecutionStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async search(input: Parameters<DiscoveryProvider["search"]>[0]): Promise<RawSearchResultV1[]> {
    const startedAt = this.now();
    try {
      const result = await this.client.search(input.plan, input.signal);
      const normalized = normalizeSearxngResults(
        result.response,
        input.plan,
        this.now(),
        this.maximumResults,
      );
      if (result.response.results.length > 0 && normalized.length === 0) {
        throw new ProviderError(
          "SEARXNG_NO_COMPATIBLE_ENGINES",
          "SearXNG returned results but none had a compatible title and HTTP URL.",
          this.id,
        );
      }
      const completedAt = this.now();
      this.executions.record({
        providerId: this.id,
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
        providerUsage: { freeRequests: result.attempts },
      });
      return normalized;
    } catch (error) {
      const completedAt = this.now();
      const httpError = error instanceof ProviderHttpError ? error : undefined;
      const code =
        error instanceof ProviderError ? error.code : mappedProviderErrorCode("SEARXNG", error);
      this.executions.record({
        providerId: this.id,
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
        errorCode: code,
        safeErrorMessage: safeErrorMessage(error),
      });
      throw new ProviderError(code, safeErrorMessage(error), this.id);
    }
  }
}
