import { parse } from "node-html-parser";
import type { ExtractedContentArtifactV1 } from "../../../extraction/contracts/extracted-content-v1.js";
import type { PublicResourceFetchResult } from "../../../extraction/fetch/public-http-fetcher.js";
import type { StructuredContentArtifactV1 } from "../../../extraction/structured/contracts/structured-content-v1.js";
import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type {
  HiringSourceTargetV1,
  JobBoardSourceV1,
  SourceTargetPlanArtifactV1,
} from "../../contracts/hiring.js";
import { detectAtsUrl, isCareersLikeUrl } from "./ats-url-detector.js";
import { validateBoardRelationship, type BoardCandidate } from "./board-relationship-validator.js";
import { sameRegistrableDomain } from "./official-domain-validator.js";

const CONVENTIONAL_PATHS = [
  "/careers",
  "/jobs",
  "/company/careers",
  "/about/careers",
  "/about/jobs",
];

export interface CareersSearchResult {
  url: string;
  companyNameObserved?: string;
}

export interface CareersSourceDiscoveryDependencies {
  fetchPage?: (url: string, signal?: AbortSignal) => Promise<PublicResourceFetchResult>;
  search?: (
    target: HiringSourceTargetV1,
    queries: string[],
    signal?: AbortSignal,
  ) => Promise<CareersSearchResult[]>;
}

export interface CareersSourceDiscoveryResult {
  boards: JobBoardSourceV1[];
  warnings: string[];
  probesAttempted: number;
  searchQueriesAttempted: number;
}

function addCandidate(candidates: Map<string, BoardCandidate>, candidate: BoardCandidate): void {
  let canonical: string;
  try {
    canonical = canonicalizePublicUrl(candidate.url);
  } catch {
    return;
  }
  const detected = detectAtsUrl(canonical);
  const provider = candidate.explicitProviderId ?? detected?.providerId ?? "generic_careers_page";
  const boardSlug = candidate.boardSlug ?? detected?.boardSlug;
  const providerRegion = candidate.providerRegion ?? detected?.providerRegion;
  const normalized: BoardCandidate = {
    url: canonical,
    evidenceType: candidate.evidenceType,
    ...(candidate.officialCareersPageUrl === undefined
      ? {}
      : { officialCareersPageUrl: candidate.officialCareersPageUrl }),
    ...(candidate.companyNameObserved === undefined
      ? {}
      : { companyNameObserved: candidate.companyNameObserved }),
    ...(candidate.explicitProviderId === undefined
      ? {}
      : { explicitProviderId: candidate.explicitProviderId }),
    ...(boardSlug === undefined ? {} : { boardSlug }),
    ...(providerRegion === undefined ? {} : { providerRegion }),
  };
  const key = `${provider}\n${canonical}`;
  const existing = candidates.get(key);
  if (existing === undefined) {
    candidates.set(key, normalized);
    return;
  }
  const priority: Record<BoardCandidate["evidenceType"], number> = {
    linked_from_official_site: 6,
    structured_jobposting: 5,
    conventional_path: 4,
    generic_careers_page: 3,
    explicit_board_url: 2,
    search_result: 1,
  };
  if (priority[normalized.evidenceType] > priority[existing.evidenceType]) {
    candidates.set(key, {
      ...existing,
      ...normalized,
      ...(normalized.officialCareersPageUrl === undefined
        ? existing.officialCareersPageUrl === undefined
          ? {}
          : { officialCareersPageUrl: existing.officialCareersPageUrl }
        : { officialCareersPageUrl: normalized.officialCareersPageUrl }),
    });
  }
}

function linksFromHtml(body: Uint8Array, baseUrl: string): string[] {
  const root = parse(new TextDecoder().decode(body), {
    lowerCaseTagName: true,
    comment: false,
  });
  root
    .querySelectorAll("script,style,noscript,iframe,form,button,input,textarea,select,object,embed")
    .forEach((node) => node.remove());
  const links: string[] = [];
  for (const anchor of root.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href");
    if (href === undefined) continue;
    try {
      links.push(canonicalizePublicUrl(new URL(href, baseUrl).toString()));
    } catch {
      continue;
    }
    if (links.length >= 2_000) break;
  }
  return [...new Set(links)];
}

function targetMatchesOrganization(
  target: HiringSourceTargetV1,
  observed: string | undefined,
): boolean {
  if (observed === undefined) return true;
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/gu, "");
  const left = normalize(target.companyNameHint);
  const right = normalize(observed);
  return left.length >= 3 && right.length >= 3 && (left.includes(right) || right.includes(left));
}

function matchingStructuredItems(
  target: HiringSourceTargetV1,
  structuredContent: StructuredContentArtifactV1 | undefined,
) {
  if (structuredContent === undefined || target.companyDomainHint === undefined) return [];
  const companyDomain = target.companyDomainHint;
  return structuredContent.items.filter((item) => {
    const url = item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl;
    try {
      return sameRegistrableDomain(url, companyDomain);
    } catch {
      return false;
    }
  });
}

function addExistingEvidence(input: {
  target: HiringSourceTargetV1;
  extractedContent?: ExtractedContentArtifactV1;
  structuredContent?: StructuredContentArtifactV1;
  candidates: Map<string, BoardCandidate>;
}): void {
  for (const url of input.target.candidateBoardUrls) {
    addCandidate(input.candidates, { url, evidenceType: "explicit_board_url" });
  }
  for (const url of input.target.candidateCareersUrls) {
    const ats = detectAtsUrl(url);
    addCandidate(input.candidates, {
      url,
      evidenceType: ats === undefined ? "generic_careers_page" : "explicit_board_url",
    });
  }

  for (const item of matchingStructuredItems(input.target, input.structuredContent)) {
    const itemUrl = item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl;
    if (isCareersLikeUrl(itemUrl)) {
      addCandidate(input.candidates, { url: itemUrl, evidenceType: "generic_careers_page" });
    }
    for (const link of item.links) {
      if (!link.safe || link.url === undefined) continue;
      const detected = detectAtsUrl(link.url);
      if (detected !== undefined) {
        addCandidate(input.candidates, {
          url: link.url,
          evidenceType: "linked_from_official_site",
          officialCareersPageUrl: itemUrl,
        });
      } else if (isCareersLikeUrl(link.url)) {
        try {
          if (
            input.target.companyDomainHint !== undefined &&
            sameRegistrableDomain(link.url, input.target.companyDomainHint)
          ) {
            addCandidate(input.candidates, {
              url: link.url,
              evidenceType: "generic_careers_page",
              officialCareersPageUrl: itemUrl,
            });
          }
        } catch {
          continue;
        }
      }
    }
  }

  for (const item of input.extractedContent?.items ?? []) {
    const sourceUrl = item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl;
    for (const entity of item.structuredData ?? []) {
      if (!entity.types.includes("JobPosting")) continue;
      if (!targetMatchesOrganization(input.target, entity.hiringOrganizationName)) continue;
      addCandidate(input.candidates, {
        url: entity.url ?? sourceUrl,
        evidenceType: "structured_jobposting",
        explicitProviderId: "jobposting_jsonld",
        ...(entity.hiringOrganizationName === undefined
          ? {}
          : { companyNameObserved: entity.hiringOrganizationName }),
      });
    }
  }
}

async function probeConventionalPaths(input: {
  target: HiringSourceTargetV1;
  configuration: SourceAdapterConfiguration;
  candidates: Map<string, BoardCandidate>;
  dependencies: CareersSourceDiscoveryDependencies;
  signal?: AbortSignal;
  warnings: string[];
}): Promise<number> {
  if (
    input.dependencies.fetchPage === undefined ||
    input.target.officialWebsiteUrlHint === undefined ||
    input.target.companyDomainHint === undefined
  ) {
    return 0;
  }
  const origin = new URL(canonicalizePublicUrl(input.target.officialWebsiteUrlHint)).origin;
  let attempts = 0;
  for (const path of CONVENTIONAL_PATHS.slice(
    0,
    input.configuration.hiring.maximumConventionalPathProbes,
  )) {
    const url = `${origin}${path}`;
    attempts += 1;
    try {
      const result = await input.dependencies.fetchPage(url, input.signal);
      const finalUrl = canonicalizePublicUrl(result.finalUrl);
      const detected = detectAtsUrl(finalUrl);
      if (detected !== undefined) {
        addCandidate(input.candidates, {
          url: finalUrl,
          evidenceType: "linked_from_official_site",
          officialCareersPageUrl: url,
        });
        continue;
      }
      if (sameRegistrableDomain(finalUrl, input.target.companyDomainHint)) {
        addCandidate(input.candidates, {
          url: finalUrl,
          evidenceType: "conventional_path",
        });
      }
      for (const link of linksFromHtml(result.body, finalUrl)) {
        if (detectAtsUrl(link) !== undefined) {
          addCandidate(input.candidates, {
            url: link,
            evidenceType: "linked_from_official_site",
            officialCareersPageUrl: finalUrl,
          });
        } else if (
          isCareersLikeUrl(link) &&
          sameRegistrableDomain(link, input.target.companyDomainHint)
        ) {
          addCandidate(input.candidates, {
            url: link,
            evidenceType: "generic_careers_page",
            officialCareersPageUrl: finalUrl,
          });
        }
      }
    } catch (error) {
      const code =
        error instanceof Error
          ? (error.message.split(":")[0] ?? "CAREERS_PAGE_NOT_FOUND")
          : "CAREERS_PAGE_NOT_FOUND";
      input.warnings.push(`${code}: ${url} did not produce a usable public careers source.`);
    }
  }
  return attempts;
}

async function searchFallback(input: {
  target: HiringSourceTargetV1;
  configuration: SourceAdapterConfiguration;
  candidates: Map<string, BoardCandidate>;
  dependencies: CareersSourceDiscoveryDependencies;
  signal?: AbortSignal;
  warnings: string[];
}): Promise<number> {
  if (input.dependencies.search === undefined) return 0;
  const queries = [
    `"${input.target.companyNameHint}" careers`,
    ...(input.target.companyDomainHint === undefined
      ? []
      : [`site:${input.target.companyDomainHint} careers jobs`]),
  ].slice(0, input.configuration.hiring.maximumDiscoveryQueriesPerTarget);
  if (queries.length === 0) return 0;
  try {
    const results = await input.dependencies.search(input.target, queries, input.signal);
    for (const result of results) {
      const detected = detectAtsUrl(result.url);
      if (detected !== undefined || isCareersLikeUrl(result.url)) {
        addCandidate(input.candidates, {
          url: result.url,
          evidenceType: "search_result",
          ...(result.companyNameObserved === undefined
            ? {}
            : { companyNameObserved: result.companyNameObserved }),
        });
      }
    }
  } catch {
    input.warnings.push(
      `CAREERS_PAGE_NOT_FOUND: free search fallback failed for ${input.target.companyNameHint}.`,
    );
  }
  return queries.length;
}

export async function discoverHiringBoards(input: {
  sourceTargetPlan: SourceTargetPlanArtifactV1;
  extractedContent?: ExtractedContentArtifactV1;
  structuredContent?: StructuredContentArtifactV1;
  configuration: SourceAdapterConfiguration;
  dependencies?: CareersSourceDiscoveryDependencies;
  signal?: AbortSignal;
}): Promise<CareersSourceDiscoveryResult> {
  const dependencies = input.dependencies ?? {};
  const warnings: string[] = [];
  const boards: JobBoardSourceV1[] = [];
  let probesAttempted = 0;
  let searchQueriesAttempted = 0;

  for (const target of input.sourceTargetPlan.targets.filter(
    (candidate) => candidate.status === "selected",
  )) {
    const candidates = new Map<string, BoardCandidate>();
    addExistingEvidence({
      target,
      ...(input.extractedContent === undefined ? {} : { extractedContent: input.extractedContent }),
      ...(input.structuredContent === undefined
        ? {}
        : { structuredContent: input.structuredContent }),
      candidates,
    });
    if (candidates.size === 0) {
      probesAttempted += await probeConventionalPaths({
        target,
        configuration: input.configuration,
        candidates,
        dependencies,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        warnings,
      });
    }
    if (candidates.size === 0) {
      searchQueriesAttempted += await searchFallback({
        target,
        configuration: input.configuration,
        candidates,
        dependencies,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        warnings,
      });
    }
    const validated = [...candidates.values()]
      .map((candidate) =>
        validateBoardRelationship({
          requestId: input.sourceTargetPlan.requestId,
          target,
          candidate,
          minimumConfidence: input.configuration.hiring.minimumBoardRelationshipConfidence,
        }),
      )
      .sort(
        (left, right) =>
          right.relationshipConfidence - left.relationshipConfidence ||
          left.providerId.localeCompare(right.providerId) ||
          left.publicBoardUrl.localeCompare(right.publicBoardUrl),
      );
    const selected = validated
      .filter((board) => board.status === "validated")
      .slice(0, input.configuration.hiring.maximumBoardsPerTarget);
    boards.push(...selected);
    if (selected.length === 0) {
      boards.push(...validated.filter((board) => board.status !== "validated").slice(0, 1));
      warnings.push(
        `ATS_BOARD_NOT_DETECTED: no validated public hiring board was found for ${target.companyNameHint}.`,
      );
    }
    if (
      validated.filter((board) => board.status === "validated").length >
      input.configuration.hiring.maximumBoardsPerTarget
    ) {
      warnings.push(
        `ATS_BOARD_LIMIT_REACHED: extra validated boards were skipped for ${target.companyNameHint}.`,
      );
    }
  }

  const uniqueBoards = [...new Map(boards.map((board) => [board.boardId, board])).values()];
  return { boards: uniqueBoards, warnings, probesAttempted, searchQueriesAttempted };
}
