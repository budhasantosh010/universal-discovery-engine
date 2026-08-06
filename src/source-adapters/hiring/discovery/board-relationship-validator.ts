import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import { SourceAdapterRegistry } from "../../registry/source-adapter-registry.js";
import type {
  HiringProviderIdV1,
  HiringSourceTargetV1,
  JobBoardSourceV1,
} from "../../contracts/hiring.js";
import { deterministicJobBoardId } from "../../contracts/identity.js";
import { detectAtsUrl } from "./ats-url-detector.js";
import { sameRegistrableDomain } from "./official-domain-validator.js";

export type BoardDiscoveryEvidenceType =
  | "linked_from_official_site"
  | "conventional_path"
  | "structured_jobposting"
  | "search_result"
  | "explicit_board_url"
  | "generic_careers_page";

export interface BoardCandidate {
  url: string;
  evidenceType: BoardDiscoveryEvidenceType;
  officialCareersPageUrl?: string;
  companyNameObserved?: string;
  explicitProviderId?: HiringProviderIdV1;
  boardSlug?: string;
  providerRegion?: string;
}

function nameSimilarity(left: string, right: string): number {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/gu, "");
  const a = normalize(left);
  const b = normalize(right);
  if (a.length < 2 || b.length < 2) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.8;
  return 0;
}

function accessCategory(providerId: HiringProviderIdV1): JobBoardSourceV1["accessCategory"] {
  const capability = new SourceAdapterRegistry().get(providerId);
  if (capability === undefined) throw new Error(`Unknown source adapter: ${providerId}`);
  return capability.accessCategory;
}

export function validateBoardRelationship(input: {
  requestId: string;
  target: HiringSourceTargetV1;
  candidate: BoardCandidate;
  minimumConfidence: number;
}): JobBoardSourceV1 {
  const publicBoardUrl = canonicalizePublicUrl(input.candidate.url);
  const detected = detectAtsUrl(publicBoardUrl);
  const providerId =
    input.candidate.explicitProviderId ??
    detected?.providerId ??
    (input.candidate.evidenceType === "structured_jobposting"
      ? "jobposting_jsonld"
      : "generic_careers_page");
  const boardSlug = input.candidate.boardSlug ?? detected?.boardSlug;
  const providerRegion = input.candidate.providerRegion ?? detected?.providerRegion;
  const evidence: JobBoardSourceV1["relationshipEvidence"] = [];
  let confidence = 0.2;

  if (input.candidate.evidenceType === "linked_from_official_site") {
    confidence += 0.62;
    evidence.push({
      type: "linked_from_official_site",
      description:
        "The public ATS or careers URL was linked directly from a validated official company page.",
      confidence: 0.95,
    });
  }
  if (input.candidate.evidenceType === "conventional_path") {
    confidence += 0.45;
    evidence.push({
      type: "same_registrable_domain",
      description: "A bounded conventional careers path resolved on the validated official domain.",
      confidence: 0.85,
    });
  }
  if (input.candidate.evidenceType === "structured_jobposting") {
    confidence += 0.55;
    evidence.push({
      type: "jobposting_organization_match",
      description:
        "Public JobPosting structured data names an organization consistent with the target.",
      confidence: 0.85,
    });
  }
  if (input.candidate.evidenceType === "search_result") {
    confidence += 0.22;
    evidence.push({
      type: "search_result_match",
      description:
        "A public search result associated the target company with this board or careers URL.",
      confidence: 0.55,
    });
  }
  if (input.candidate.evidenceType === "explicit_board_url") {
    confidence += 0.3;
    evidence.push({
      type: "search_result_match",
      description:
        "The source target plan carried this explicit public board URL from upstream evidence.",
      confidence: 0.65,
    });
  }
  if (input.candidate.evidenceType === "generic_careers_page") {
    confidence += 0.38;
    evidence.push({
      type: "same_registrable_domain",
      description: "The generic careers page is on the validated company registrable domain.",
      confidence: 0.8,
    });
  }

  if (
    input.target.companyDomainHint !== undefined &&
    sameRegistrableDomain(publicBoardUrl, input.target.companyDomainHint)
  ) {
    confidence += 0.25;
    evidence.push({
      type: "same_registrable_domain",
      description: "The board or careers URL shares the target's registrable domain.",
      confidence: 0.95,
    });
  }

  const observedName = input.candidate.companyNameObserved;
  const nameScore =
    observedName === undefined ? 0 : nameSimilarity(input.target.companyNameHint, observedName);
  if (nameScore > 0) {
    confidence += nameScore * 0.2;
    evidence.push({
      type:
        providerId === "jobposting_jsonld"
          ? "jobposting_organization_match"
          : "board_metadata_match",
      description: "The public board metadata or structured data matches the target company name.",
      confidence: Math.min(1, 0.55 + nameScore * 0.4),
    });
  }

  if (boardSlug !== undefined) {
    const slugScore = nameSimilarity(
      input.target.companyNameHint,
      boardSlug.replace(/[-_]+/gu, " "),
    );
    if (slugScore > 0) {
      confidence += slugScore * 0.08;
      evidence.push({
        type: "slug_match",
        description:
          "The board slug is consistent with the target company name, but slug evidence alone is weak.",
        confidence: 0.35 + slugScore * 0.2,
      });
    }
  }

  confidence = Math.min(1, confidence * (0.8 + input.target.confidence * 0.2));
  const strongEvidence = evidence.some(
    (item) =>
      [
        "linked_from_official_site",
        "same_registrable_domain",
        "jobposting_organization_match",
        "board_metadata_match",
      ].includes(item.type) && item.confidence >= 0.75,
  );
  const status: JobBoardSourceV1["status"] =
    confidence >= input.minimumConfidence && strongEvidence
      ? "validated"
      : confidence >= 0.4
        ? "low_confidence"
        : "rejected";
  const boardWithoutId: Omit<JobBoardSourceV1, "boardId"> = {
    targetId: input.target.targetId,
    providerId,
    accessCategory: accessCategory(providerId),
    ...(boardSlug === undefined ? {} : { boardSlug }),
    ...(providerRegion === undefined ? {} : { providerRegion }),
    publicBoardUrl,
    ...(input.candidate.officialCareersPageUrl === undefined
      ? {}
      : { officialCareersPageUrl: canonicalizePublicUrl(input.candidate.officialCareersPageUrl) }),
    companyNameHint: input.target.companyNameHint,
    ...(input.target.companyDomainHint === undefined
      ? {}
      : { companyDomainHint: input.target.companyDomainHint }),
    relationshipConfidence: confidence,
    relationshipEvidence:
      evidence.length > 0
        ? evidence
        : [
            {
              type: "slug_match",
              description: "Only weak board-slug evidence was available.",
              confidence: 0.2,
            },
          ],
    status,
    limitations: [
      ...(status !== "validated"
        ? ["The company-board relationship did not reach the configured strong-evidence threshold."]
        : []),
      "A validated public board relationship is evidence of public hiring activity, not purchase intent or approved budget.",
    ],
  };
  return {
    boardId: deterministicJobBoardId({
      requestId: input.requestId,
      targetId: input.target.targetId,
      providerId,
      publicBoardUrl,
    }),
    ...boardWithoutId,
  };
}
