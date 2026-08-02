import type { RawSearchResultV1 } from "../../contracts/index.js";
import type { LiveProviderExecutionStore } from "../../execution/index.js";
import { ProviderHttpError, safeErrorMessage } from "../../http/index.js";
import type { DiscoveryProvider } from "../discovery-provider.js";
import type { ProviderCapabilityV1 } from "../provider-capability.js";
import { ProviderError } from "../provider-error.js";
import type { HackerNewsFirebaseClient } from "./hacker-news-firebase-client.js";
import type { HackerNewsAlgoliaClient } from "./hacker-news-algolia-client.js";
import { applyHackerNewsItemEnrichment } from "./hacker-news-item-enricher.js";
import { normalizeHackerNewsHit } from "./hacker-news-normalizer.js";

export class HackerNewsAlgoliaProvider implements DiscoveryProvider {
  readonly id = "hacker_news_algolia";
  readonly category = "free" as const;
  readonly capabilities: ProviderCapabilityV1 = {
    providerId: this.id,
    searchMethods: ["keyword_search", "site_search", "public_api"],
    sourceZones: ["forums_communities", "deep_comments", "developer_ecosystem", "social_posts"],
    supportsFreshnessFilter: true,
    supportsGeoFilter: false,
    supportsLanguageFilter: false,
    supportsPagination: false,
    supportsMonitoring: false,
    supportsStructuredData: true,
    rateLimitPerMinute: 166,
    estimatedCostPerRequest: 0,
    riskLevel: "low" as const,
  };

  constructor(
    private readonly client: HackerNewsAlgoliaClient,
    private readonly firebase: HackerNewsFirebaseClient | undefined,
    private readonly executions: LiveProviderExecutionStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async search(input: Parameters<DiscoveryProvider["search"]>[0]): Promise<RawSearchResultV1[]> {
    const startedAt = this.now();
    try {
      const result = await this.client.search(input.plan, input.signal);
      const accepted: RawSearchResultV1[] = [];
      for (const originalHit of result.response.hits) {
        if (accepted.length >= input.plan.maximumResults) break;
        const item = this.firebase
          ? await this.firebase.getItem(originalHit.objectID, input.plan, input.signal)
          : null;
        const hit = applyHackerNewsItemEnrichment(originalHit, item);
        const normalized = normalizeHackerNewsHit(hit, input.plan, this.now());
        if (normalized !== null) accepted.push(normalized);
      }
      const completedAt = this.now();
      this.executions.record({
        providerId: "hacker_news_algolia",
        queryId: input.plan.id,
        sourceZone: input.plan.sourceZone,
        searchMethod: input.plan.searchMethod,
        operation: "search",
        startedAt,
        completedAt,
        durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        attempts: result.attempts,
        statusCode: result.statusCode,
        resultsReceived: result.response.hits.length,
        resultsAccepted: accepted.length,
        rateLimited: result.rateLimited,
        success: true,
        providerUsage: { hnRequests: result.attempts },
      });
      return accepted;
    } catch (error) {
      const completedAt = this.now();
      const httpError = error instanceof ProviderHttpError ? error : undefined;
      this.executions.record({
        providerId: "hacker_news_algolia",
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
            : "HN_ALGOLIA_FAILURE",
        safeErrorMessage: safeErrorMessage(error),
      });
      throw new ProviderError(
        error instanceof ProviderError || error instanceof ProviderHttpError
          ? error.code
          : "HN_ALGOLIA_FAILURE",
        safeErrorMessage(error),
        this.id,
      );
    }
  }
}
