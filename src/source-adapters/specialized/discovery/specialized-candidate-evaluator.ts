import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import { registrableDomain } from "../../hiring/discovery/official-domain-validator.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  SpecializedSourceCandidateCollectionArtifactV1Schema,
  type SourceAuthorityClassV1,
  type SpecializedDesiredSignalV1,
  type SpecializedSourceCandidateCollectionArtifactV1,
  type SpecializedSourceCandidateV1,
  type SpecializedSourceContextArtifactV1,
  type SpecializedSourceRouteV1,
  type SpecializedSourceTypeV1,
} from "../../contracts/specialized.js";
import {
  deterministicSpecializedCandidateId,
  deterministicSpecializedCandidatesId,
} from "../../contracts/specialized-identity.js";

export const SPECIALIZED_CANDIDATE_CLASSIFIER_VERSION = "c1-j5.candidate-classifier.v1";

export interface SpecializedSearchResult {
  url: string;
  title: string;
  snippet?: string;
  publishedAt?: string;
  authorOrCompany?: string;
  queryId: string;
  signalType: SpecializedDesiredSignalV1;
}

export interface SpecializedCandidateProbe {
  url: string;
  title?: string;
  organizationName?: string;
  description?: string;
  textExcerpt?: string;
  feedUrls?: string[];
  publishedAt?: string;
  accessible: boolean;
  limitations: string[];
}

const EXCLUDED_DOMAINS = new Set([
  "google.com",
  "bing.com",
  "duckduckgo.com",
  "startpage.com",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "github.com",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
]);

function classifySourceType(
  text: string,
  domain: string,
): { type: SpecializedSourceTypeV1; confidence: number } {
  const lower = text.toLowerCase();
  if (/\b(procurement|tender|contract notice|bid opportunities?)\b/u.test(lower))
    return {
      type: /procurement/u.test(lower) ? "procurement_portal" : "tender_portal",
      confidence: 0.88,
    };
  if (/\b(licen[cs](?:e|ing)|professional register|registrant)\b/u.test(lower))
    return { type: "licensing_registry", confidence: 0.82 };
  if (/\b(inspection|quality rating|inspection database)\b/u.test(lower))
    return { type: "inspection_database", confidence: 0.82 };
  if (/\b(regulator|regulatory authority|commission|ombudsman|inspectorate)\b/u.test(lower))
    return { type: "regulator", confidence: 0.9 };
  if (
    /(?:^|\.)gov\.[a-z]{2,}$|\.gov$/u.test(domain) ||
    /\b(ministry|department of|government agency|government authority)\b/u.test(lower)
  )
    return { type: "government", confidence: 0.9 };
  if (/\b(standards? body|standards? institute|standardization)\b/u.test(lower))
    return { type: "standards_body", confidence: 0.82 };
  if (/\b(professional body|professional council|professional institute)\b/u.test(lower))
    return { type: "professional_body", confidence: 0.82 };
  if (/\b(association|society|trade body|federation|chamber)\b/u.test(lower))
    return { type: "industry_association", confidence: 0.8 };
  if (/\b(research database|research repository|academic papers?|journal archive)\b/u.test(lower))
    return { type: "research_database", confidence: 0.78 };
  if (/\b(directory|supplier directory|member directory|business directory)\b/u.test(lower))
    return { type: "industry_directory", confidence: 0.72 };
  if (/\b(conference|expo|summit)\b/u.test(lower)) return { type: "conference", confidence: 0.7 };
  if (/\b(news|magazine|journal|trade publication|industry publication)\b/u.test(lower))
    return { type: "trade_publication", confidence: 0.68 };
  return { type: "other", confidence: 0.35 };
}

function authorityClass(
  type: SpecializedSourceTypeV1,
  domain: string,
  text: string,
): SourceAuthorityClassV1 {
  const lower = text.toLowerCase();
  const governmentDomain = /(?:^|\.)gov(?:\.[a-z]{2})?$|(?:^|\.)gov\.[a-z]{2,}$/u.test(domain);
  if (governmentDomain && type === "regulator") return "regulatory_primary";
  if (governmentDomain || type === "government" || type === "government_database")
    return "official_primary";
  if (type === "regulator" && /\b(regulatory authority|regulator|statutory)\b/u.test(lower))
    return "regulatory_primary";
  if (["industry_association", "professional_body", "standards_body"].includes(type))
    return "industry_body";
  if (
    [
      "trade_publication",
      "research_database",
      "specialist_news_aggregator",
      "specialist_dataset",
    ].includes(type)
  )
    return "specialist_secondary";
  if (["industry_directory", "company_registry", "licensing_registry"].includes(type))
    return "directory";
  if (type === "specialist_forum") return "community";
  return "unknown";
}

const AUTHORITY_SCORE: Record<SourceAuthorityClassV1, number> = {
  official_primary: 1,
  regulatory_primary: 1,
  industry_body: 0.85,
  specialist_secondary: 0.7,
  directory: 0.5,
  community: 0.35,
  unknown: 0.25,
};

function textTokens(value: string): Set<string> {
  return new Set(value.toLowerCase().match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? []);
}

function overlapScore(text: string, targets: string[]): number {
  if (targets.length === 0) return 0.5;
  const haystack = textTokens(text);
  const targetTokens = new Set(targets.flatMap((target) => [...textTokens(target)]));
  if (targetTokens.size === 0) return 0.5;
  let matches = 0;
  for (const token of targetTokens) if (haystack.has(token)) matches += 1;
  return Math.min(1, matches / Math.max(2, Math.min(8, targetTokens.size)));
}

function geographyEvidence(
  domain: string,
  text: string,
  context: SpecializedSourceContextArtifactV1,
): { score: number; matches: string[] } {
  if (context.geographies.every((entry) => entry.type === "global"))
    return { score: 0.8, matches: ["global"] };
  const lower = text.toLowerCase();
  const matches = context.geographies
    .filter(
      (geo) =>
        lower.includes(geo.label.toLowerCase()) ||
        (geo.code !== undefined && lower.includes(geo.code.toLowerCase())),
    )
    .map((geo) => geo.code ?? geo.label);
  const countryCode = context.geographies
    .find((geo) => geo.type === "country")
    ?.code?.toLowerCase();
  if (matches.length > 0) return { score: 1, matches };
  if (countryCode !== undefined && domain.endsWith(`.${countryCode}`))
    return { score: 0.7, matches: [countryCode.toUpperCase()] };
  return { score: 0.2, matches: [] };
}

function freshScore(publishedAt: string | undefined, now: Date): number {
  if (publishedAt === undefined) return 0.45;
  const time = Date.parse(publishedAt);
  if (Number.isNaN(time)) return 0.35;
  const ageDays = Math.max(0, (now.getTime() - time) / 86_400_000);
  return Math.max(0.2, Math.min(1, 1 - ageDays / 365));
}

function routes(): SpecializedSourceRouteV1[] {
  return [{ route: "generic_site_search" as const }, { route: "generic_page_extraction" as const }];
}

export function evaluateSpecializedCandidates(input: {
  requestId: string;
  context: SpecializedSourceContextArtifactV1;
  searchResults: SpecializedSearchResult[];
  probes: Map<string, SpecializedCandidateProbe>;
  configuration: SourceAdapterConfiguration;
  now?: Date;
}): SpecializedSourceCandidateCollectionArtifactV1 {
  const now = input.now ?? new Date();
  const byDomain = new Map<string, SpecializedSearchResult[]>();
  let searchResultsEvaluated = 0;
  for (const result of input.searchResults) {
    searchResultsEvaluated += 1;
    let domain: string;
    try {
      const canonical = canonicalizePublicUrl(result.url);
      domain = registrableDomain(canonical);
    } catch {
      continue;
    }
    if (EXCLUDED_DOMAINS.has(domain)) continue;
    const values = byDomain.get(domain) ?? [];
    values.push(result);
    byDomain.set(domain, values);
  }
  const candidates: SpecializedSourceCandidateV1[] = [];
  for (const [domain, results] of [...byDomain.entries()].slice(
    0,
    input.configuration.specialized.maximumCandidates,
  )) {
    const probe = input.probes.get(domain);
    const discoveredUrls = [...new Set(results.map((result) => result.url))].slice(0, 50);
    const text = [
      domain,
      ...results.flatMap((result) => [result.title, result.snippet, result.authorOrCompany]),
      probe?.title,
      probe?.organizationName,
      probe?.description,
      probe?.textExcerpt,
    ]
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .join(" ");
    const classification = classifySourceType(text, domain);
    const authority = authorityClass(classification.type, domain, text);
    const industryLabels = input.context.industries.flatMap((industry) => [
      industry.industryId.replaceAll("_", " "),
      industry.label,
    ]);
    const industry = overlapScore(text, industryLabels);
    const signalSet = new Set(results.map((result) => result.signalType));
    const signal = Math.min(
      1,
      signalSet.size / Math.max(1, Math.min(3, input.context.desiredSignals.length)),
    );
    const geo = geographyEvidence(domain, text, input.context);
    const freshness = freshScore(
      probe?.publishedAt ?? results.find((result) => result.publishedAt !== undefined)?.publishedAt,
      now,
    );
    const availableRoutes = routes();
    const structure = availableRoutes.some((route) => route.route === "generic_feed")
      ? 0.9
      : classification.type === "other"
        ? 0.5
        : 0.7;
    const accessibility = probe === undefined ? 0.65 : probe.accessible ? 1 : 0.1;
    const diversity = classification.type === "other" ? 0.45 : 0.75;
    const raw =
      industry * 0.28 +
      signal * 0.22 +
      geo.score * 0.15 +
      AUTHORITY_SCORE[authority] * 0.12 +
      freshness * 0.08 +
      structure * 0.07 +
      accessibility * 0.05 +
      diversity * 0.03;
    const wrongIndustryPenalty = industry < 0.12 ? 0.25 : 0;
    const inaccessiblePenalty = probe?.accessible === false ? 0.2 : 0;
    const total = Math.max(0, Math.min(1, raw - wrongIndustryPenalty - inaccessiblePenalty));
    const selected =
      total >= input.configuration.specialized.sourceScoreThreshold && accessibility >= 0.5;
    candidates.push({
      candidateId: deterministicSpecializedCandidateId({ requestId: input.requestId, domain }),
      domain,
      discoveredUrls,
      ...((probe?.title ?? results[0]?.title) ? { title: probe?.title ?? results[0]?.title } : {}),
      ...((probe?.organizationName ??
      results.find((result) => result.authorOrCompany !== undefined)?.authorOrCompany)
        ? {
            organizationName:
              probe?.organizationName ??
              results.find((result) => result.authorOrCompany !== undefined)?.authorOrCompany,
          }
        : {}),
      sourceType: classification.type,
      sourceTypeConfidence: classification.confidence,
      industries: industry >= 0.12 ? input.context.industries.map((entry) => entry.industryId) : [],
      geographies: geo.matches,
      signals: [...signalSet],
      authorityClass: authority,
      scores: {
        industry,
        signal,
        geography: geo.score,
        authority: AUTHORITY_SCORE[authority],
        freshness,
        structure,
        accessibility,
        diversity,
        total,
      },
      availableRoutes,
      selected,
      selectionReasons: selected
        ? [
            `Candidate met the ${input.configuration.specialized.sourceScoreThreshold.toFixed(2)} threshold using ${SPECIALIZED_CANDIDATE_CLASSIFIER_VERSION}.`,
          ]
        : [],
      rejectionReasons: selected
        ? []
        : [
            probe?.accessible === false
              ? "Candidate page was not accessible through the approved safe public route."
              : "Candidate source score was below the configured selection threshold.",
          ],
      limitations: [
        "Dynamic candidate classification is deterministic and evidence-bound; candidate text cannot permanently alter the trusted source registry.",
        ...(classification.type === "other"
          ? ["Source type remained uncertain and was conservatively classified as other."]
          : []),
        ...(probe?.limitations ?? []),
      ],
    });
  }
  candidates.sort(
    (left, right) =>
      right.scores.total - left.scores.total || left.domain.localeCompare(right.domain),
  );
  const withoutId: Omit<SpecializedSourceCandidateCollectionArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "specialized_source_candidates.v1",
    requestId: input.requestId,
    specializedSourceContextArtifactId: input.context.artifactId,
    candidates,
    summary: {
      searchResultsEvaluated,
      uniqueDomains: byDomain.size,
      candidatesAccepted: candidates.filter((candidate) => candidate.selected).length,
      candidatesRejected: candidates.filter((candidate) => !candidate.selected).length,
    },
    warnings: [],
  };
  return SpecializedSourceCandidateCollectionArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicSpecializedCandidatesId(withoutId),
  });
}
