import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../contracts/index.js";
import { cleanHtmlText, validHttpUrl } from "../free-search/index.js";
import type { SearxngResponse } from "./searxng-response-schema.js";

function safePublishedAt(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

export function normalizeSearxngResults(
  response: SearxngResponse,
  plan: SearchExecutionPlanV1,
  discoveredAt: string,
  maximumResults: number,
): RawSearchResultV1[] {
  const results: RawSearchResultV1[] = [];
  for (const [index, item] of response.results.entries()) {
    if (results.length >= maximumResults) break;
    const title = cleanHtmlText(item.title);
    const url = validHttpUrl(item.url);
    if (!title || !url) continue;
    const snippet = cleanHtmlText(item.content) ?? title;
    const publishedAt = safePublishedAt(item.publishedDate);
    results.push({
      providerResultId: `searxng:${plan.id}:${String(index)}`,
      queryId: plan.id,
      query: plan.query,
      providerId: "searxng_search",
      providerCategory: "free",
      discoveryGoal: plan.discoveryGoal,
      searchMethod: plan.searchMethod,
      sourceZone: plan.sourceZone,
      signalIntent: plan.signalIntent,
      title,
      snippet,
      url,
      discoveredAt,
      ...(publishedAt === undefined ? {} : { publishedAt }),
      credibility: "medium",
      riskLevel: "low",
      domainPackIds: plan.domainPackIds,
      raw: {
        engines: item.engines ?? (item.engine ? [item.engine] : []),
        ...(item.category === undefined ? {} : { category: item.category }),
      },
    });
  }
  return results;
}
