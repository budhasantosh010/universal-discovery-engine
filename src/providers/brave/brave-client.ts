import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { ProviderHttpClient } from "../../http/index.js";
import type { LiveProviderBudget } from "../live-provider-budget.js";
import { createBraveSearchUrl } from "./brave-request.js";
import {
  BraveWebSearchResponseSchema,
  type BraveWebSearchResponse,
} from "./brave-response-schema.js";

export class BraveClient {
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
    response: BraveWebSearchResponse;
    attempts: number;
    statusCode: number;
    rateLimited: boolean;
  }> {
    const result = await this.http.requestJson({
      providerId: "brave_web_search",
      url: createBraveSearchUrl(plan, this.maximumResults),
      headers: {
        "X-Subscription-Token": this.apiKey,
        Accept: "application/json",
        "Accept-Encoding": "gzip",
      },
      ...(signal === undefined ? {} : { signal }),
      schema: BraveWebSearchResponseSchema,
      beforeAttempt: () => this.budget.consume("brave_web_search"),
    });
    return {
      response: result.data,
      attempts: result.attempts,
      statusCode: result.statusCode,
      rateLimited: result.rateLimited,
    };
  }
}
