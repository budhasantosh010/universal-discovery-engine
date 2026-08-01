import { createHash } from "node:crypto";
import type { NormalizedDiscoveryResultV2, RawSearchResultV1 } from "../contracts/index.js";
import { normalizeDate } from "./normalize-date.js";
import { normalizeDomain } from "./normalize-domain.js";
import { normalizeText } from "./normalize-text.js";
import { normalizeUrl } from "./normalize-url.js";

export function normalizeResult(result: RawSearchResultV1): NormalizedDiscoveryResultV2 {
  const url = normalizeUrl(result.url);
  const publishedAt = normalizeDate(result.publishedAt);
  const authorOrCompany = normalizeText(result.authorOrCompany);
  const language = normalizeText(result.language);
  const country = normalizeText(result.country);
  const region = normalizeText(result.region);
  const city = normalizeText(result.city);
  return {
    id: `result_${createHash("sha256").update(`${result.providerId}:${result.providerResultId}`).digest("hex").slice(0, 16)}`,
    queryId: result.queryId,
    query: normalizeText(result.query) ?? result.query,
    providerId: result.providerId,
    providerCategory: result.providerCategory,
    discoveryGoal: result.discoveryGoal,
    searchMethod: result.searchMethod,
    sourceZone: result.sourceZone,
    signalIntent: result.signalIntent,
    title: normalizeText(result.title) ?? result.title,
    snippet: normalizeText(result.snippet) ?? result.snippet,
    url,
    domain: normalizeDomain(url),
    ...(authorOrCompany ? { authorOrCompany } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    discoveredAt: new Date(result.discoveredAt).toISOString(),
    ...(language ? { language } : {}),
    ...(country ? { country } : {}),
    ...(region ? { region } : {}),
    ...(city ? { city } : {}),
    ...(result.credibility ? { credibility: result.credibility } : {}),
    ...(result.riskLevel ? { riskLevel: result.riskLevel } : {}),
    ...(result.raw !== undefined ? { raw: structuredClone(result.raw) } : {}),
  };
}
