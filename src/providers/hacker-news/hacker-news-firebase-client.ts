import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { LiveProviderExecutionStore } from "../../execution/index.js";
import type { ProviderHttpClient } from "../../http/index.js";
import { ProviderHttpError, safeErrorMessage } from "../../http/index.js";
import type { LiveProviderBudget } from "../live-provider-budget.js";
import { ProviderError } from "../provider-error.js";
import {
  HackerNewsMaxItemSchema,
  NullableHackerNewsFirebaseItemSchema,
  type HackerNewsFirebaseItem,
} from "./hacker-news-firebase-schema.js";

const BASE_URL = "https://hacker-news.firebaseio.com/v0";

export class HackerNewsFirebaseClient {
  constructor(
    private readonly http: ProviderHttpClient,
    private readonly budget: LiveProviderBudget,
    private readonly executions: LiveProviderExecutionStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async getItem(
    itemId: string | number,
    plan: SearchExecutionPlanV1,
    signal?: AbortSignal,
  ): Promise<HackerNewsFirebaseItem | null> {
    const startedAt = this.now();
    try {
      const response = await this.http.requestJson({
        providerId: "hacker_news_firebase",
        url: `${BASE_URL}/item/${encodeURIComponent(String(itemId))}.json`,
        ...(signal === undefined ? {} : { signal }),
        schema: NullableHackerNewsFirebaseItemSchema,
        beforeAttempt: () => this.budget.consume("hacker_news_firebase"),
      });
      const item = response.data;
      const accepted = item !== null && item.deleted !== true && item.dead !== true;
      const completedAt = this.now();
      this.executions.record({
        providerId: "hacker_news_firebase",
        queryId: plan.id,
        sourceZone: plan.sourceZone,
        searchMethod: plan.searchMethod,
        operation: "item_enrichment",
        startedAt,
        completedAt,
        durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        attempts: response.attempts,
        statusCode: response.statusCode,
        resultsReceived: item === null ? 0 : 1,
        resultsAccepted: accepted ? 1 : 0,
        rateLimited: response.rateLimited,
        success: true,
        providerUsage: { hnRequests: response.attempts },
      });
      if (!accepted) {
        this.executions.warning(`HN Firebase skipped unavailable item ${String(itemId)}.`);
        return null;
      }
      return item;
    } catch (error) {
      const completedAt = this.now();
      const httpError = error instanceof ProviderHttpError ? error : undefined;
      this.executions.record({
        providerId: "hacker_news_firebase",
        queryId: plan.id,
        sourceZone: plan.sourceZone,
        searchMethod: plan.searchMethod,
        operation: "item_enrichment",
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
            : "HN_FIREBASE_FAILURE",
        safeErrorMessage: safeErrorMessage(error),
      });
      this.executions.warning(
        `HN Firebase enrichment failed for item ${String(itemId)}; the Algolia result was preserved.`,
      );
      return null;
    }
  }

  async getMaxItem(signal?: AbortSignal): Promise<number> {
    const response = await this.http.requestJson({
      providerId: "hacker_news_firebase",
      url: `${BASE_URL}/maxitem.json`,
      ...(signal === undefined ? {} : { signal }),
      schema: HackerNewsMaxItemSchema,
      beforeAttempt: () => this.budget.consume("hacker_news_firebase"),
    });
    return response.data;
  }
}
