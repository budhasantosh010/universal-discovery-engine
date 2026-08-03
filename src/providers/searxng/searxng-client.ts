import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { ProviderHttpClient } from "../../http/index.js";
import type { LiveProviderBudget } from "../live-provider-budget.js";
import { createSearxngSearchUrl } from "./searxng-request.js";
import { SearxngResponseSchema, type SearxngResponse } from "./searxng-response-schema.js";

export class SearxngClient {
  constructor(
    private readonly http: ProviderHttpClient,
    private readonly budget: LiveProviderBudget,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly maximumJsonBytes: number,
  ) {}

  async search(
    plan: SearchExecutionPlanV1,
    signal?: AbortSignal,
  ): Promise<{
    response: SearxngResponse;
    attempts: number;
    statusCode: number;
    rateLimited: boolean;
  }> {
    const result = await this.http.requestJson({
      providerId: "searxng_search",
      url: createSearxngSearchUrl(this.baseUrl, plan),
      headers: { Accept: "application/json" },
      ...(signal === undefined ? {} : { signal }),
      timeoutMs: this.timeoutMs,
      maxResponseBytes: this.maximumJsonBytes,
      expectedContentTypes: ["application/json", "text/json"],
      schema: SearxngResponseSchema,
      beforeAttempt: () => this.budget.consume("searxng_search"),
    });
    return {
      response: result.data,
      attempts: result.attempts,
      statusCode: result.statusCode,
      rateLimited: result.rateLimited,
    };
  }
}
