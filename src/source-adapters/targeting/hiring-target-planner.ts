import type { DiscoveryRequestV1, SearchResultsArtifactV2 } from "../../contracts/index.js";
import { canonicalDigest } from "../../extraction/contracts/artifact-identity.js";
import type { ExtractedContentArtifactV1 } from "../../extraction/contracts/extracted-content-v1.js";
import type { StructuredContentArtifactV1 } from "../../extraction/structured/contracts/structured-content-v1.js";
import { canonicalizePublicUrl } from "../../extraction/security/url-canonicalizer.js";
import type { SourceAdapterConfiguration } from "../config/source-adapter-config.js";
import {
  SourceTargetPlanArtifactV1Schema,
  type HiringSourceTargetV1,
  type SourceTargetPlanArtifactV1,
} from "../contracts/hiring.js";
import {
  deterministicHiringTargetId,
  deterministicSourceTargetPlanId,
} from "../contracts/identity.js";
import { detectAtsUrl, isCareersLikeUrl } from "../hiring/discovery/ats-url-detector.js";
import {
  isGenericDirectoryDomain,
  registrableDomain,
} from "../hiring/discovery/official-domain-validator.js";

interface Candidate {
  companyName: string;
  domain?: string;
  officialUrl?: string;
  careersUrls: Set<string>;
  boardUrls: Set<string>;
  references: HiringSourceTargetV1["evidenceReferences"];
  reasons: Set<string>;
  limitations: Set<string>;
  score: number;
  organizationEvidence: boolean;
  jobPostingEvidence: boolean;
}

function normalizedName(value: string): string {
  return value
    .replace(/\s+(?:careers?|jobs?|hiring|open positions).*$/iu, "")
    .replace(/[|–—-].*$/u, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function candidateKey(name: string, domain?: string): string {
  return domain === undefined
    ? `name:${normalizedName(name).toLowerCase()}`
    : `domain:${registrableDomain(domain)}`;
}

function missionPublicUrls(request: DiscoveryRequestV1): string[] {
  const text = [request.description, request.subject.description].join("\n");
  return [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/giu)]
    .map((match) => match[0].replace(/[.,;:!?]+$/u, ""))
    .map((value) => safeUrl(value))
    .filter((value): value is string => value !== undefined);
}

function companyNameFromBoardSlug(value: string): string {
  return value
    .split(/[-_]+/u)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function addReference(
  candidate: Candidate,
  reference: HiringSourceTargetV1["evidenceReferences"][number],
): void {
  if (
    !candidate.references.some(
      (existing) =>
        existing.artifactKind === reference.artifactKind && existing.itemId === reference.itemId,
    )
  ) {
    candidate.references.push(reference);
  }
}

function safeUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  try {
    return canonicalizePublicUrl(value);
  } catch {
    return undefined;
  }
}

function inferCompanyName(input: {
  authorOrCompany?: string;
  title?: string;
  domain?: string;
}): string | undefined {
  const author =
    input.authorOrCompany === undefined ? undefined : normalizedName(input.authorOrCompany);
  if (author !== undefined && author.length >= 2) return author;
  const title = input.title === undefined ? undefined : normalizedName(input.title);
  if (
    title !== undefined &&
    title.length >= 2 &&
    !/^(careers?|jobs?|open positions)$/iu.test(title)
  ) {
    return title;
  }
  if (input.domain !== undefined) {
    const label = registrableDomain(input.domain).split(".")[0];
    if (label !== undefined && label.length >= 2) {
      return label
        .split(/[-_]+/u)
        .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
        .join(" ");
    }
  }
  return undefined;
}

function ensureCandidate(
  candidates: Map<string, Candidate>,
  input: { companyName: string; domain?: string; officialUrl?: string },
): Candidate {
  const name = normalizedName(input.companyName);
  const sameName = [...candidates.values()].find(
    (candidate) => normalizedName(candidate.companyName).toLowerCase() === name.toLowerCase(),
  );
  const key = candidateKey(name, input.domain);
  const existing = candidates.get(key) ?? sameName;
  if (existing !== undefined) {
    if (existing.domain === undefined && input.domain !== undefined)
      existing.domain = registrableDomain(input.domain);
    if (existing.officialUrl === undefined && input.officialUrl !== undefined)
      existing.officialUrl = input.officialUrl;
    return existing;
  }
  const candidate: Candidate = {
    companyName: name,
    ...(input.domain === undefined ? {} : { domain: registrableDomain(input.domain) }),
    ...(input.officialUrl === undefined ? {} : { officialUrl: input.officialUrl }),
    careersUrls: new Set<string>(),
    boardUrls: new Set<string>(),
    references: [],
    reasons: new Set<string>(),
    limitations: new Set<string>(),
    score: 0,
    organizationEvidence: false,
    jobPostingEvidence: false,
  };
  candidates.set(key, candidate);
  return candidate;
}

export interface HiringTargetPlannerInput {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  extractedContent?: ExtractedContentArtifactV1;
  structuredContent?: StructuredContentArtifactV1;
  configuration: SourceAdapterConfiguration;
}

export function buildHiringSourceTargetPlan(
  input: HiringTargetPlannerInput,
): SourceTargetPlanArtifactV1 {
  const candidates = new Map<string, Candidate>();
  if (input.request.subject.name !== undefined) {
    const candidate = ensureCandidate(candidates, { companyName: input.request.subject.name });
    candidate.score += 0.15;
    candidate.reasons.add("The mission explicitly names the subject.");
    candidate.limitations.add("The mission name alone does not prove an official company domain.");
  }

  for (const publicUrl of missionPublicUrls(input.request)) {
    const detectedAts = detectAtsUrl(publicUrl);
    if (detectedAts?.boardSlug === undefined) continue;
    const candidate = ensureCandidate(candidates, {
      companyName: companyNameFromBoardSlug(detectedAts.boardSlug),
    });
    candidate.boardUrls.add(publicUrl);
    candidate.score += 0.28;
    candidate.reasons.add("The mission explicitly supplied a public ATS board URL.");
    candidate.limitations.add(
      "A mission-supplied board URL is a targeting hint only until public board metadata validates the company relationship.",
    );
  }

  for (const result of input.searchResults.results) {
    const url = safeUrl(result.url);
    if (url === undefined) continue;
    const detectedAts = detectAtsUrl(url);
    const resultDomain = result.domain ?? new URL(url).hostname;
    const companyName = inferCompanyName({
      ...(result.authorOrCompany === undefined ? {} : { authorOrCompany: result.authorOrCompany }),
      title: result.title,
      domain: resultDomain,
    });
    if (companyName === undefined) continue;
    const domain = detectedAts === undefined ? registrableDomain(resultDomain) : undefined;
    if (domain !== undefined && isGenericDirectoryDomain(domain)) continue;
    const candidate = ensureCandidate(candidates, {
      companyName,
      ...(domain === undefined ? {} : { domain }),
      ...(detectedAts === undefined ? { officialUrl: url } : {}),
    });
    addReference(candidate, {
      artifactKind: "search_results.v2",
      itemId: result.id,
      reason:
        detectedAts === undefined
          ? "Search result supplied a possible official company URL."
          : "Search result supplied a public ATS board URL.",
    });
    candidate.score += result.credibility === "official" ? 0.35 : 0.12;
    if (result.credibility === "official")
      candidate.reasons.add("Search provider marked the result as official.");
    if (detectedAts !== undefined) {
      candidate.boardUrls.add(url);
      candidate.score += 0.18;
      candidate.reasons.add(`A public ${detectedAts.providerId} URL was discovered.`);
    } else if (isCareersLikeUrl(url)) {
      candidate.careersUrls.add(url);
      candidate.score += 0.18;
      candidate.reasons.add(
        "An apparent careers URL was discovered on the possible official domain.",
      );
    } else {
      candidate.score += 0.08;
      candidate.reasons.add("A possible official company website was discovered.");
    }
  }

  for (const item of input.extractedContent?.items ?? []) {
    const canonicalUrl = safeUrl(item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl);
    if (canonicalUrl === undefined) continue;
    for (const entity of item.structuredData ?? []) {
      const companyName = entity.organizationName ?? entity.hiringOrganizationName;
      if (companyName === undefined) continue;
      const domain =
        detectAtsUrl(canonicalUrl) === undefined ? registrableDomain(canonicalUrl) : undefined;
      const candidate = ensureCandidate(candidates, {
        companyName,
        ...(domain === undefined ? {} : { domain }),
        ...(domain === undefined ? {} : { officialUrl: canonicalUrl }),
      });
      addReference(candidate, {
        artifactKind: "extracted_content.v1",
        itemId: item.extractionItemId,
        reason:
          entity.organizationName !== undefined
            ? "Organization JSON-LD names the company."
            : "JobPosting JSON-LD names the hiring organization.",
      });
      if (entity.organizationName !== undefined) {
        candidate.organizationEvidence = true;
        candidate.score += 0.25;
        candidate.reasons.add("Organization JSON-LD supports the company identity.");
      }
      if (entity.hiringOrganizationName !== undefined) {
        candidate.jobPostingEvidence = true;
        candidate.score += 0.2;
        candidate.reasons.add("JobPosting JSON-LD supports the hiring-organization identity.");
      }
      if (isCareersLikeUrl(canonicalUrl)) candidate.careersUrls.add(canonicalUrl);
      const entityUrl = safeUrl(entity.url);
      if (entityUrl !== undefined) {
        const ats = detectAtsUrl(entityUrl);
        if (ats !== undefined) candidate.boardUrls.add(entityUrl);
        else if (isCareersLikeUrl(entityUrl)) candidate.careersUrls.add(entityUrl);
      }
    }
  }

  for (const item of input.structuredContent?.items ?? []) {
    const itemUrl = safeUrl(item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl);
    const organizationName = item.sourceMetadata.organizationName;
    if (itemUrl === undefined || organizationName === undefined) continue;
    const domain = detectAtsUrl(itemUrl) === undefined ? registrableDomain(itemUrl) : undefined;
    const candidate = ensureCandidate(candidates, {
      companyName: organizationName,
      ...(domain === undefined ? {} : { domain, officialUrl: itemUrl }),
    });
    addReference(candidate, {
      artifactKind: "structured_content.v1",
      itemId: item.structuredContentItemId,
      reason: "Structured source metadata names the organization.",
    });
    candidate.organizationEvidence = true;
    candidate.score += 0.22;
    candidate.reasons.add("Structured content metadata supports the organization identity.");
    if (isCareersLikeUrl(itemUrl)) candidate.careersUrls.add(itemUrl);
    for (const link of item.links) {
      if (!link.safe || link.url === undefined) continue;
      const linkUrl = safeUrl(link.url);
      if (linkUrl === undefined) continue;
      const ats = detectAtsUrl(linkUrl);
      if (ats !== undefined) {
        candidate.boardUrls.add(linkUrl);
        candidate.score += 0.08;
        candidate.reasons.add("The structured official page links to a public ATS board.");
      } else if (isCareersLikeUrl(linkUrl)) {
        candidate.careersUrls.add(linkUrl);
        candidate.score += 0.05;
      }
    }
  }

  const ordered = [...candidates.values()]
    .map((candidate) => {
      const corroborationBonus = Math.min(
        0.15,
        Math.max(0, candidate.references.length - 1) * 0.04,
      );
      const officialBonus =
        candidate.domain !== undefined && candidate.officialUrl !== undefined ? 0.12 : 0;
      const confidence = Math.min(1, candidate.score + corroborationBonus + officialBonus);
      return { candidate, confidence };
    })
    .sort(
      (left, right) =>
        right.confidence - left.confidence ||
        left.candidate.companyName.localeCompare(right.candidate.companyName) ||
        (left.candidate.domain ?? "").localeCompare(right.candidate.domain ?? ""),
    );

  let selected = 0;
  const targets: HiringSourceTargetV1[] = ordered.map(({ candidate, confidence }) => {
    const hasResolvableSource =
      candidate.domain !== undefined ||
      candidate.boardUrls.size > 0 ||
      candidate.careersUrls.size > 0;
    let status: HiringSourceTargetV1["status"];
    let skipOrFailureCode: string | undefined;
    if (!hasResolvableSource) {
      status = "manual_required";
      skipOrFailureCode = "HIRING_TARGET_DOMAIN_MISSING";
    } else if (confidence < input.configuration.hiring.minimumTargetConfidence) {
      status = "skipped";
      skipOrFailureCode = "HIRING_TARGET_CONFIDENCE_TOO_LOW";
    } else if (selected >= input.configuration.hiring.maximumTargets) {
      status = "skipped";
      skipOrFailureCode = "HIRING_TARGET_LIMIT_REACHED";
    } else {
      status = "selected";
      selected += 1;
    }
    const targetWithoutId = {
      companyNameHint: candidate.companyName,
      ...(candidate.domain === undefined ? {} : { companyDomainHint: candidate.domain }),
      ...(candidate.officialUrl === undefined
        ? {}
        : { officialWebsiteUrlHint: candidate.officialUrl }),
      evidenceReferences: candidate.references.sort(
        (left, right) =>
          left.artifactKind.localeCompare(right.artifactKind) ||
          left.itemId.localeCompare(right.itemId),
      ),
      confidence,
      selectionReasons: [...candidate.reasons].sort(),
      candidateCareersUrls: [...candidate.careersUrls].sort(),
      candidateBoardUrls: [...candidate.boardUrls]
        .sort()
        .slice(0, input.configuration.hiring.maximumBoardsPerTarget * 4),
      status,
      ...(skipOrFailureCode === undefined ? {} : { skipOrFailureCode }),
      limitations: [...candidate.limitations].sort(),
    } satisfies Omit<HiringSourceTargetV1, "targetId">;
    return {
      targetId: deterministicHiringTargetId({
        requestId: input.searchResults.requestId,
        companyName: candidate.companyName,
        ...(candidate.domain === undefined ? {} : { companyDomain: candidate.domain }),
      }),
      ...targetWithoutId,
    };
  });

  const artifactWithoutId: Omit<SourceTargetPlanArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "source_target_plan.v1",
    requestId: input.searchResults.requestId,
    sourceFamily: "hiring",
    searchResultsDigest: canonicalDigest(input.searchResults),
    ...(input.structuredContent === undefined
      ? {}
      : {
          structuredContentArtifactId: input.structuredContent.artifactId,
          structuredContentDigest: canonicalDigest(input.structuredContent),
        }),
    policy: {
      maximumTargets: input.configuration.hiring.maximumTargets,
      minimumTargetConfidence: input.configuration.hiring.minimumTargetConfidence,
      maximumBoardsPerTarget: input.configuration.hiring.maximumBoardsPerTarget,
      maximumDiscoveryQueriesPerTarget: input.configuration.hiring.maximumDiscoveryQueriesPerTarget,
    },
    targets,
    summary: {
      candidatesEvaluated: targets.length,
      targetsSelected: targets.filter((target) => target.status === "selected").length,
      targetsSkipped: targets.filter((target) => target.status === "skipped").length,
      targetsManualRequired: targets.filter((target) => target.status === "manual_required").length,
    },
    warnings: [
      "Hiring targets are deterministic public-source hypotheses, not verified buyer identities.",
    ],
  };
  return SourceTargetPlanArtifactV1Schema.parse({
    ...artifactWithoutId,
    artifactId: deterministicSourceTargetPlanId(artifactWithoutId),
  });
}
