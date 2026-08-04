import type { NormalizedDiscoveryResultV2 } from "../../contracts/index.js";
import type { CrawlFrontierItemV1 } from "../contracts/index.js";
import { FRONTIER_SCORING_WEIGHTS, MANUAL_ONLY_HOSTS } from "./frontier-policy.js";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "for",
  "from",
  "in",
  "is",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

function clamp(value: number): number {
  return Math.max(0, Math.min(1, Number(value.toFixed(6))));
}

function tokens(value: string): string[] {
  return [
    ...new Set(
      value
        .toLowerCase()
        .normalize("NFKC")
        .split(/[^\p{L}\p{N}]+/u)
        .filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
    ),
  ];
}

function coverage(needles: string[], haystack: Set<string>): number {
  if (needles.length === 0) return 0.5;
  return clamp(needles.filter((token) => haystack.has(token)).length / needles.length);
}

function sourceCredibility(result: NormalizedDiscoveryResultV2): number {
  return { official: 1, high: 0.85, medium: 0.6, low: 0.3 }[result.credibility ?? "medium"];
}

function freshness(result: NormalizedDiscoveryResultV2, now: Date): number {
  if (result.publishedAt === undefined) return 0.5;
  const ageDays = Math.max(0, (now.getTime() - Date.parse(result.publishedAt)) / 86_400_000);
  if (ageDays <= 30) return 1;
  if (ageDays <= 180) return 0.85;
  if (ageDays <= 365) return 0.65;
  if (ageDays <= 730) return 0.45;
  return 0.25;
}

function entitySpecificity(result: NormalizedDiscoveryResultV2, url: URL): number {
  const path = url.pathname.toLowerCase();
  const title = result.title.toLowerCase();
  const specificMarkers =
    /article|blog|news|job|career|product|software|case-study|press|event|project|company|about/u;
  const genericMarkers = /search|category|tag|topics|explore|feed|home/u;
  const segments = path.split("/").filter(Boolean).length;
  if (genericMarkers.test(path) || genericMarkers.test(title)) return 0.25;
  if (specificMarkers.test(path) || specificMarkers.test(title)) return 0.9;
  if (segments >= 3) return 0.8;
  if (segments >= 1 && title.length >= 20) return 0.65;
  return 0.35;
}

function extractionCostPenalty(url: URL): number {
  let penalty = 0;
  if (url.search.length > 120) penalty += 0.35;
  if (url.searchParams.size > 6) penalty += 0.25;
  if (/\/api\/|\/graphql|\/download|\/print|\/amp\/?$/u.test(url.pathname.toLowerCase()))
    penalty += 0.35;
  if (url.pathname.length > 220) penalty += 0.2;
  return clamp(penalty);
}

function platformRiskPenalty(result: NormalizedDiscoveryResultV2, url: URL): number {
  if (MANUAL_ONLY_HOSTS.has(url.hostname.toLowerCase())) return 1;
  if (result.riskLevel === "high") return 0.9;
  if (result.riskLevel === "medium") return 0.45;
  if (/login|signin|account|auth|challenge/u.test(url.pathname.toLowerCase())) return 0.8;
  return 0.1;
}

export interface FrontierScoringContext {
  now: Date;
  seenDomains: ReadonlySet<string>;
  seenTitleDomainKeys: ReadonlySet<string>;
  duplicateCanonicalUrl: boolean;
}

export function scoreFrontierCandidate(
  result: NormalizedDiscoveryResultV2,
  canonicalUrl: string,
  context: FrontierScoringContext,
): Pick<CrawlFrontierItemV1, "priority" | "priorityComponents" | "selectionReasons" | "riskLevel"> {
  const url = new URL(canonicalUrl);
  const queryTerms = tokens(result.query);
  const documentTerms = new Set(tokens(`${result.title} ${result.snippet} ${url.pathname}`));
  const queryMatch = coverage(queryTerms, documentTerms);
  const credibility = sourceCredibility(result);
  const fresh = freshness(result, context.now);
  const specificity = entitySpecificity(result, url);
  const signalStrength = clamp(
    queryMatch * 0.7 + (result.signalIntent === "general_relevance" ? 0.3 : 0.55),
  );
  const titleDomainKey = `${url.hostname}:${tokens(result.title).join("-")}`;
  const novelty = context.seenDomains.has(url.hostname)
    ? context.seenTitleDomainKeys.has(titleDomainKey)
      ? 0.2
      : 0.55
    : 1;
  const cost = extractionCostPenalty(url);
  const platformRisk = platformRiskPenalty(result, url);
  const duplication = context.duplicateCanonicalUrl
    ? 1
    : context.seenTitleDomainKeys.has(titleDomainKey)
      ? 0.7
      : 0;
  const positive =
    queryMatch * FRONTIER_SCORING_WEIGHTS.queryMatch +
    credibility * FRONTIER_SCORING_WEIGHTS.sourceCredibility +
    fresh * FRONTIER_SCORING_WEIGHTS.freshness +
    specificity * FRONTIER_SCORING_WEIGHTS.entitySpecificity +
    signalStrength * FRONTIER_SCORING_WEIGHTS.signalStrength +
    novelty * FRONTIER_SCORING_WEIGHTS.novelty;
  const penalties =
    cost * FRONTIER_SCORING_WEIGHTS.extractionCostPenalty +
    platformRisk * FRONTIER_SCORING_WEIGHTS.platformRiskPenalty +
    duplication * FRONTIER_SCORING_WEIGHTS.duplicationPenalty;
  const priority = clamp(positive - penalties);
  const reasons = [
    `Query-term coverage ${queryMatch.toFixed(2)}.`,
    `Source credibility ${credibility.toFixed(2)}.`,
    `Entity specificity ${specificity.toFixed(2)}.`,
    novelty >= 0.8
      ? "Adds a new source domain."
      : "Domain or page pattern already appears in this run.",
  ];
  return {
    priority,
    priorityComponents: {
      queryMatch,
      sourceCredibility: credibility,
      freshness: fresh,
      entitySpecificity: specificity,
      signalStrength,
      novelty,
      extractionCostPenalty: cost,
      platformRiskPenalty: platformRisk,
      duplicationPenalty: duplication,
    },
    selectionReasons: reasons,
    riskLevel: platformRisk >= 0.8 ? "high" : platformRisk >= 0.4 ? "medium" : "low",
  };
}
