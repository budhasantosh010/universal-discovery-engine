import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { FixtureCatalogRecord } from "./fixture-catalog.js";

export function toRawFixtureResult(
  record: FixtureCatalogRecord,
  plan: SearchExecutionPlanV1,
  discoveredAt: string,
): RawSearchResultV1 {
  return {
    providerResultId: record.id,
    queryId: plan.id,
    query: plan.query,
    providerId: "fixture_search_provider",
    providerCategory: "fixture",
    discoveryGoal: plan.discoveryGoal,
    searchMethod: plan.searchMethod,
    sourceZone: record.sourceZone,
    signalIntent: record.signalIntent,
    title: record.title,
    snippet: record.snippet,
    url: record.url,
    authorOrCompany: record.authorOrCompany,
    ...(record.publishedAt ? { publishedAt: record.publishedAt } : {}),
    discoveredAt,
    language: record.language,
    country: record.country,
    ...(record.region ? { region: record.region } : {}),
    ...(record.city ? { city: record.city } : {}),
    credibility: record.credibility,
    riskLevel: record.riskLevel,
    domainPackIds: [record.domainPackId],
    targetEntityTypes: record.targetEntityTypes,
    raw: { fixture: true, duplicateOf: record.duplicateOf },
  };
}
