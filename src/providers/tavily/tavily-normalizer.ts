import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { TavilySearchResponse } from "./tavily-response-schema.js";

export function normalizeTavilyResults(
  response: TavilySearchResponse,
  plan: SearchExecutionPlanV1,
  discoveredAt: string,
): RawSearchResultV1[] {
  return response.results.map((result, index) => ({
    providerResultId: response.request_id ? `${response.request_id}:${String(index)}` : result.url,
    queryId: plan.id,
    query: plan.query,
    providerId: "tavily_search",
    providerCategory: "paid",
    discoveryGoal: plan.discoveryGoal,
    searchMethod: plan.searchMethod,
    sourceZone: plan.sourceZone,
    signalIntent: plan.signalIntent,
    title: result.title,
    snippet: result.content,
    url: result.url,
    discoveredAt,
    credibility: plan.sourceZone === "company_websites" ? "high" : "medium",
    riskLevel: "low",
    domainPackIds: plan.domainPackIds,
    raw: result.score === undefined ? {} : { providerRelevance: result.score },
  }));
}
