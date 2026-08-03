import type { RawSearchResultV1 } from "../../contracts/index.js";
import type { LiveProviderExecutionStore } from "../../execution/index.js";
import { ProviderHttpError, safeErrorMessage } from "../../http/index.js";
import type { DiscoveryProvider } from "../discovery-provider.js";
import { mappedProviderErrorCode } from "../free-search/index.js";
import type { ProviderCapabilityV1 } from "../provider-capability.js";
import { ProviderError } from "../provider-error.js";
import type { DuckDuckGoHtmlClient } from "./duckduckgo-html-client.js";
import { normalizeDuckDuckGoResults } from "./duckduckgo-normalizer.js";

export class DuckDuckGoHtmlSearchProvider implements DiscoveryProvider {
  readonly id = "duckduckgo_html_search";
  readonly category = "free" as const;
  readonly capabilities: ProviderCapabilityV1 = {
    providerId: this.id,
    searchMethods: ["keyword_search", "site_search"],
    sourceZones: [
      "general_web",
      "search_results",
      "company_websites",
      "industry_publications",
      "news_media",
    ],
    supportsFreshnessFilter: false,
    supportsGeoFilter: false,
    supportsLanguageFilter: false,
    supportsPagination: false,
    supportsMonitoring: false,
    supportsStructuredData: false,
    riskLevel: "medium",
  };

  constructor(
    private readonly client: DuckDuckGoHtmlClient,
    private readonly maximumResults: number,
    private readonly executions: LiveProviderExecutionStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async search(input: Parameters<DiscoveryProvider["search"]>[0]): Promise<RawSearchResultV1[]> {
    const startedAt = this.now();
    try {
      const result = await this.client.search(input.plan, input.signal);
      const normalized = normalizeDuckDuckGoResults(
        result.items,
        input.plan,
        this.now(),
        this.maximumResults,
      );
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
        resultsReceived: result.items.length,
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
        error instanceof ProviderError ? error.code : mappedProviderErrorCode("DDG", error);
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
