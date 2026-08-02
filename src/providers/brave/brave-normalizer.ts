import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { BraveWebSearchResponse } from "./brave-response-schema.js";

function exactPublishedAt(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const exact =
    /^\d{4}-\d{2}-\d{2}(?:T|\s)/.test(value) ||
    /^[A-Z][a-z]{2},\s\d{1,2}\s[A-Z][a-z]{2}\s\d{4}/.test(value);
  if (!exact) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function normalizeBraveResults(
  response: BraveWebSearchResponse,
  plan: SearchExecutionPlanV1,
  discoveredAt: string,
): RawSearchResultV1[] {
  return (response.web?.results ?? []).map((result, index) => {
    const publishedAt = exactPublishedAt(result.age);
    return {
      providerResultId: `${plan.id}:${String(index)}:${result.url}`,
      queryId: plan.id,
      query: plan.query,
      providerId: "brave_web_search",
      providerCategory: "paid",
      discoveryGoal: plan.discoveryGoal,
      searchMethod: plan.searchMethod,
      sourceZone: plan.sourceZone,
      signalIntent: plan.signalIntent,
      title: result.title,
      snippet: result.description,
      url: result.url,
      ...(publishedAt === undefined ? {} : { publishedAt }),
      discoveredAt,
      credibility: plan.sourceZone === "company_websites" ? "high" : "medium",
      riskLevel: "low",
      domainPackIds: plan.domainPackIds,
    };
  });
}
