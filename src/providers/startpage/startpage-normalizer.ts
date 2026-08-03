import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { ParsedHtmlSearchResult } from "../free-search/index.js";

export function normalizeStartpageResults(
  items: ParsedHtmlSearchResult[],
  plan: SearchExecutionPlanV1,
  discoveredAt: string,
  maximumResults: number,
): RawSearchResultV1[] {
  return items.slice(0, maximumResults).map((item, index) => ({
    providerResultId: `startpage:${plan.id}:${String(index)}`,
    queryId: plan.id,
    query: plan.query,
    providerId: "startpage_html_search",
    providerCategory: "free",
    discoveryGoal: plan.discoveryGoal,
    searchMethod: plan.searchMethod,
    sourceZone: plan.sourceZone,
    signalIntent: plan.signalIntent,
    title: item.title,
    snippet: item.snippet ?? item.title,
    url: item.url,
    discoveredAt,
    credibility: "medium",
    riskLevel: "medium",
    domainPackIds: plan.domainPackIds,
  }));
}
