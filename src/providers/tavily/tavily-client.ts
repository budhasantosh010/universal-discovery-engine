import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { ProviderHttpClient } from "../../http/index.js";
import type { LiveProviderBudget } from "../live-provider-budget.js";
import { createTavilySearchRequest } from "./tavily-request.js";
import { TavilySearchResponseSchema, type TavilySearchResponse } from "./tavily-response-schema.js";

export class TavilyClient {
  constructor(
    private readonly http: ProviderHttpClient,
    private readonly budget: LiveProviderBudget,
    private readonly apiKey: string,
    private readonly maximumResults: number,
  ) {}

  async search(
    plan: SearchExecutionPlanV1,
    signal?: AbortSignal,
  ): Promise<{
    response: TavilySearchResponse;
    attempts: number;
    statusCode: number;
    rateLimited: boolean;
  }> {
    const result = await this.http.requestJson({
      providerId: "tavily_search",
      url: "https://api.tavily.com/search",
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(createTavilySearchRequest(plan, this.maximumResults)),
      ...(signal === undefined ? {} : { signal }),
      schema: TavilySearchResponseSchema,
      beforeAttempt: () => this.budget.consume("tavily_search"),
    });
    return {
      response: result.data,
      attempts: result.attempts,
      statusCode: result.statusCode,
      rateLimited: result.rateLimited,
    };
  }
}
