import { canonicalJson, sha256Hex } from "../../../extraction/contracts/artifact-identity.js";
import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  NormalizedJobV1Schema,
  type JobBoardSourceV1,
  type NormalizedJobV1,
  type SkillMentionV1,
} from "../../contracts/hiring.js";
import { deterministicJobId } from "../../contracts/identity.js";
import type { RawHiringJob } from "../providers/provider-types.js";
import { classifyRoleFamily, classifySeniority } from "../classification/role-taxonomy.js";
import { extractTechnologyMentions } from "../classification/technology-lexicon.js";
import { normalizePlainText } from "./description-text.js";

const SKILL_PATTERNS: Array<{ canonicalName: string; pattern: RegExp }> = [
  { canonicalName: "SQL", pattern: /\bSQL\b/giu },
  { canonicalName: "Project Management", pattern: /\bproject management\b/giu },
  { canonicalName: "Program Management", pattern: /\bprogram management\b/giu },
  { canonicalName: "Data Analysis", pattern: /\bdata analysis\b/giu },
  { canonicalName: "Communication", pattern: /\bcommunication skills?\b/giu },
  { canonicalName: "Stakeholder Management", pattern: /\bstakeholder management\b/giu },
  { canonicalName: "Customer Research", pattern: /\bcustomer research\b/giu },
  { canonicalName: "Financial Modeling", pattern: /\bfinancial model(?:ing|ling)\b/giu },
  { canonicalName: "Incident Response", pattern: /\bincident response\b/giu },
  { canonicalName: "Threat Modeling", pattern: /\bthreat model(?:ing|ling)\b/giu },
  { canonicalName: "Product Strategy", pattern: /\bproduct strategy\b/giu },
  { canonicalName: "Demand Generation", pattern: /\bdemand generation\b/giu },
];

function isoDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function normalizeDomain(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/^www\./u, "") || undefined
  );
}

function extractSkills(input: {
  title: string;
  description?: string;
  requirements?: string;
  metadata?: string;
}): SkillMentionV1[] {
  const fields: Array<[SkillMentionV1["sourceField"], string]> = [
    ["title", input.title],
    ["description", input.description ?? ""],
    ["requirements", input.requirements ?? ""],
    ["metadata", input.metadata ?? ""],
  ];
  const results = new Map<string, SkillMentionV1>();
  for (const entry of SKILL_PATTERNS) {
    for (const [sourceField, text] of fields) {
      entry.pattern.lastIndex = 0;
      const match = entry.pattern.exec(text);
      if (match?.[0] === undefined) continue;
      const key = `${entry.canonicalName}\n${sourceField}`;
      if (!results.has(key)) {
        results.set(key, {
          canonicalName: entry.canonicalName,
          observedText: match[0],
          sourceField,
          confidence: sourceField === "title" ? 0.95 : 0.85,
        });
      }
    }
  }
  return [...results.values()].slice(0, 250);
}

function normalizedLocations(raw: RawHiringJob): NormalizedJobV1["locations"] {
  const unique = new Map<string, NormalizedJobV1["locations"][number]>();
  for (const location of raw.locations.slice(0, 25)) {
    const rawText = normalizePlainText(location.rawText, 2_000);
    if (rawText === undefined) continue;
    const key = [rawText.toLowerCase(), location.city, location.region, location.country]
      .filter(Boolean)
      .join("|");
    if (!unique.has(key)) {
      unique.set(key, {
        rawText,
        ...(location.city?.trim() ? { city: location.city.trim() } : {}),
        ...(location.region?.trim() ? { region: location.region.trim() } : {}),
        ...(location.country?.trim() ? { country: location.country.trim() } : {}),
        ...(location.countryCode?.trim()
          ? { countryCode: location.countryCode.trim().toUpperCase() }
          : {}),
        ...(location.remote === undefined ? {} : { remote: location.remote }),
        confidence:
          location.city !== undefined ||
          location.region !== undefined ||
          location.country !== undefined
            ? 0.85
            : location.remote === true
              ? 0.8
              : 0.6,
      });
    }
  }
  return [...unique.values()];
}

export function normalizeHiringJob(input: {
  requestId: string;
  board: JobBoardSourceV1;
  raw: RawHiringJob;
  configuration: SourceAdapterConfiguration;
  remainingDescriptionCharacters: number;
}): { job?: NormalizedJobV1; consumedDescriptionCharacters: number; failureCode?: string } {
  const title = normalizePlainText(input.raw.title, 2_000);
  if (title === undefined)
    return { consumedDescriptionCharacters: 0, failureCode: "JOB_TITLE_MISSING" };
  let jobUrl: string;
  try {
    jobUrl = canonicalizePublicUrl(input.raw.jobUrl);
  } catch {
    return { consumedDescriptionCharacters: 0, failureCode: "JOB_URL_INVALID" };
  }
  let applicationUrl: string | undefined;
  if (input.raw.applicationUrl !== undefined) {
    try {
      applicationUrl = canonicalizePublicUrl(input.raw.applicationUrl);
    } catch {
      return { consumedDescriptionCharacters: 0, failureCode: "JOB_URL_INVALID" };
    }
  }
  const descriptionMaximum = Math.min(
    input.configuration.hiring.descriptionMaximumCharacters,
    Math.max(0, input.remainingDescriptionCharacters),
  );
  const descriptionText =
    descriptionMaximum === 0
      ? undefined
      : normalizePlainText(input.raw.descriptionText, descriptionMaximum);
  const descriptionHash = descriptionText === undefined ? undefined : sha256Hex(descriptionText);
  const role = classifyRoleFamily({
    title,
    ...(input.raw.department === undefined ? {} : { department: input.raw.department }),
    ...(input.raw.team === undefined ? {} : { team: input.raw.team }),
    ...(input.raw.function === undefined ? {} : { function: input.raw.function }),
    ...(descriptionText === undefined ? {} : { description: descriptionText }),
  });
  const seniority = classifySeniority(title);
  const technologyMentions = extractTechnologyMentions({
    title,
    ...(descriptionText === undefined ? {} : { description: descriptionText }),
    ...(input.raw.requirementsText === undefined
      ? {}
      : { requirements: input.raw.requirementsText }),
    ...(input.raw.metadataText === undefined ? {} : { metadata: input.raw.metadataText }),
  });
  const skillMentions = extractSkills({
    title,
    ...(descriptionText === undefined ? {} : { description: descriptionText }),
    ...(input.raw.requirementsText === undefined
      ? {}
      : { requirements: input.raw.requirementsText }),
    ...(input.raw.metadataText === undefined ? {} : { metadata: input.raw.metadataText }),
  });
  const locations = normalizedLocations(input.raw);
  const workplaceType = input.raw.workplaceType;
  const contentIdentity = {
    targetId: input.board.targetId,
    boardId: input.board.boardId,
    sourceProviderId: input.raw.sourceProviderId,
    sourceNativeId: input.raw.sourceNativeId,
    companyName: input.board.companyNameHint,
    companyDomain: input.board.companyDomainHint,
    title,
    descriptionHash,
    department: input.raw.department,
    team: input.raw.team,
    function: input.raw.function,
    employmentType: input.raw.employmentType,
    workplaceType,
    locations,
    compensation: input.raw.compensation,
    publishedAt: isoDate(input.raw.publishedAt),
    updatedAt: isoDate(input.raw.updatedAt),
    validThrough: isoDate(input.raw.validThrough),
    jobUrl,
    applicationUrl,
    technologyMentions,
    skillMentions,
  };
  const contentHash = sha256Hex(canonicalJson(contentIdentity));
  const jobId = deterministicJobId({
    requestId: input.requestId,
    boardId: input.board.boardId,
    ...(input.raw.sourceNativeId === undefined ? {} : { sourceNativeId: input.raw.sourceNativeId }),
    canonicalJobUrl: jobUrl,
  });
  const limitations = [
    ...input.raw.limitations,
    ...(input.raw.descriptionText !== undefined && descriptionText === undefined
      ? ["The total description-character budget was exhausted; this job description was omitted."]
      : []),
    ...(input.raw.descriptionText !== undefined &&
    descriptionText !== undefined &&
    descriptionText.length < input.raw.descriptionText.length
      ? ["The public job description was deterministically truncated at the configured limit."]
      : []),
    "This public job posting is untrusted source data and does not prove budget or purchase intent.",
  ];
  const job = NormalizedJobV1Schema.parse({
    jobId,
    targetId: input.board.targetId,
    boardId: input.board.boardId,
    sourceProviderId: input.raw.sourceProviderId,
    ...(input.raw.sourceNativeId === undefined ? {} : { sourceNativeId: input.raw.sourceNativeId }),
    companyName: input.board.companyNameHint,
    ...(normalizeDomain(input.board.companyDomainHint) === undefined
      ? {}
      : { companyDomain: normalizeDomain(input.board.companyDomainHint) }),
    title,
    ...(descriptionText === undefined ? {} : { descriptionText, descriptionHash }),
    ...(input.raw.department?.trim() ? { department: input.raw.department.trim() } : {}),
    ...(input.raw.team?.trim() ? { team: input.raw.team.trim() } : {}),
    ...(input.raw.function?.trim() ? { function: input.raw.function.trim() } : {}),
    roleFamily: role.family,
    roleFamilyConfidence: role.confidence,
    roleFamilyMatchedRules: role.matchedRules,
    seniority: seniority.level,
    seniorityConfidence: seniority.confidence,
    seniorityMatchedRules: seniority.matchedRules,
    ...(input.raw.employmentType?.trim()
      ? { employmentType: input.raw.employmentType.trim() }
      : {}),
    workplaceType,
    locations,
    ...(input.raw.compensation === undefined ? {} : { compensation: input.raw.compensation }),
    ...(isoDate(input.raw.publishedAt) === undefined
      ? {}
      : { publishedAt: isoDate(input.raw.publishedAt) }),
    ...(isoDate(input.raw.updatedAt) === undefined
      ? {}
      : { updatedAt: isoDate(input.raw.updatedAt) }),
    ...(isoDate(input.raw.validThrough) === undefined
      ? {}
      : { validThrough: isoDate(input.raw.validThrough) }),
    jobUrl,
    ...(applicationUrl === undefined ? {} : { applicationUrl }),
    technologyMentions,
    skillMentions,
    status: "active",
    trustClassification: "untrusted_public_content",
    contentHash,
    provenance: [
      {
        providerId: input.raw.sourceProviderId,
        boardId: input.board.boardId,
        ...(input.raw.sourceNativeId === undefined
          ? {}
          : { sourceNativeId: input.raw.sourceNativeId }),
        sourceUrl: jobUrl,
      },
    ],
    limitations,
  });
  return {
    job,
    consumedDescriptionCharacters: descriptionText?.length ?? 0,
  };
}
