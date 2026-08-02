import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { ProviderHttpClient } from "../../http/index.js";
import type { LiveProviderBudget } from "../live-provider-budget.js";
import {
  HackerNewsAlgoliaResponseSchema,
  type HackerNewsAlgoliaResponse,
} from "./hacker-news-algolia-schema.js";

const BASE_URL = "https://hn.algolia.com/api/v1";
const FRESH_INTENTS = new Set(["hiring", "expansion_timing", "procurement", "direct_purchase"]);

function tagsFor(plan: SearchExecutionPlanV1): string | undefined {
  if (plan.sourceZone === "deep_comments") return "comment";
  const query = plan.query.toLowerCase();
  if (query.includes("ask hn")) return "ask_hn";
  if (query.includes("show hn")) return "show_hn";
  return undefined;
}

export class HackerNewsAlgoliaClient {
  constructor(
    private readonly http: ProviderHttpClient,
    private readonly budget: LiveProviderBudget,
    private readonly maximumResults: number,
  ) {}

  async search(
    plan: SearchExecutionPlanV1,
    signal?: AbortSignal,
  ): Promise<{
    response: HackerNewsAlgoliaResponse;
    attempts: number;
    statusCode: number;
    rateLimited: boolean;
    endpoint: "search" | "search_by_date";
  }> {
    const endpoint = FRESH_INTENTS.has(plan.signalIntent) ? "search_by_date" : "search";
    const tags = tagsFor(plan);
    const parameters = new URLSearchParams({
      query: plan.query,
      hitsPerPage: String(Math.min(plan.maximumResults, this.maximumResults)),
      page: "0",
      ...(tags === undefined ? {} : { tags }),
    });
    const result = await this.http.requestJson({
      providerId: "hacker_news_algolia",
      url: `${BASE_URL}/${endpoint}?${parameters.toString()}`,
      ...(signal === undefined ? {} : { signal }),
      schema: HackerNewsAlgoliaResponseSchema,
      beforeAttempt: () => this.budget.consume("hacker_news_algolia"),
    });
    return {
      response: result.data,
      attempts: result.attempts,
      statusCode: result.statusCode,
      rateLimited: result.rateLimited,
      endpoint,
    };
  }
}
