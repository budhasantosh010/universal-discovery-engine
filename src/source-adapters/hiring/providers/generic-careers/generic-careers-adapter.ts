import { canonicalizePublicUrl } from "../../../../extraction/security/url-canonicalizer.js";
import { normalizePlainText } from "../../normalization/description-text.js";
import type {
  HiringAdapterContext,
  HiringAdapterResult,
  HiringProviderAdapter,
  RawHiringJob,
} from "../provider-types.js";

const JOB_URL_PATTERN =
  /(?:^|[-_/])(jobs?|careers?|positions?|openings?|vacancies|roles?)(?:[-_/]|$)/iu;
const APPLY_TEXT_PATTERN = /\b(?:apply|view role|view job|job details|open position|join us)\b/iu;
const JOB_TITLE_PATTERN =
  /\b(?:engineer|developer|manager|director|analyst|specialist|designer|scientist|architect|consultant|coordinator|representative|executive|officer|recruiter|accountant|counsel|researcher|technician|intern|associate|lead|head|president|chief|sales|marketing|operations|support|product|security|data)\b/iu;
const NON_JOB_PATTERN =
  /\b(?:privacy|terms|cookie|blog|news|press|about|contact|benefits|culture|values|login|sign in|home)\b/iu;
const LOCATION_PATTERN =
  /\b(?:remote|hybrid|on[- ]?site|new york|san francisco|london|berlin|paris|tokyo|singapore|dubai|canada|united states|uk|germany|france|india|australia|emea|apac|americas)\b/iu;

function matchingItems(context: HiringAdapterContext) {
  if (context.structuredContent === undefined) return [];
  let boardUrl: string;
  try {
    boardUrl = canonicalizePublicUrl(context.board.publicBoardUrl);
  } catch {
    return [];
  }
  const boardHost = new URL(boardUrl).hostname;
  return context.structuredContent.items.filter((item) => {
    try {
      const itemUrl = canonicalizePublicUrl(
        item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl,
      );
      return itemUrl === boardUrl || new URL(itemUrl).hostname === boardHost;
    } catch {
      return false;
    }
  });
}

function nearbySectionText(
  item: ReturnType<typeof matchingItems>[number],
  sectionId: string | undefined,
): string {
  if (sectionId === undefined) return "";
  const section = item.sections.find((candidate) => candidate.sectionId === sectionId);
  if (section === undefined) return "";
  const neighbors = item.sections.filter(
    (candidate) => Math.abs(candidate.sequence - section.sequence) <= 1,
  );
  return neighbors.map((candidate) => `${candidate.heading ?? ""}\n${candidate.text}`).join("\n");
}

function titleFromLink(text: string | undefined, nearby: string): string | undefined {
  const direct = normalizePlainText(text, 2_000);
  if (direct !== undefined && JOB_TITLE_PATTERN.test(direct) && !NON_JOB_PATTERN.test(direct))
    return direct;
  const heading = nearby
    .split("\n")
    .map((line) => line.trim())
    .find(
      (line) =>
        line.length >= 3 &&
        line.length <= 200 &&
        JOB_TITLE_PATTERN.test(line) &&
        !NON_JOB_PATTERN.test(line),
    );
  return heading;
}

function inferredLocation(nearby: string): string | undefined {
  const lines = nearby
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line.length <= 200);
  return lines.find((line) => LOCATION_PATTERN.test(line));
}

export class GenericCareersPageAdapter implements HiringProviderAdapter {
  readonly id = "generic_careers_page" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    await Promise.resolve();
    const started = Date.now();
    const candidates = new Map<string, RawHiringJob>();
    let rejected = 0;
    for (const item of matchingItems(context)) {
      for (const link of item.links) {
        if (!link.safe || link.url === undefined) continue;
        let jobUrl: string;
        try {
          jobUrl = canonicalizePublicUrl(link.url);
        } catch {
          rejected += 1;
          continue;
        }
        const nearby = nearbySectionText(item, link.sourceSectionId);
        const title = titleFromLink(link.text, nearby);
        const urlSignal = JOB_URL_PATTERN.test(new URL(jobUrl).pathname);
        const applySignal = APPLY_TEXT_PATTERN.test(`${link.text ?? ""} ${nearby}`);
        const location = inferredLocation(nearby);
        const repeatedStructureSignal =
          item.links.filter((candidate) => {
            if (!candidate.safe || candidate.url === undefined) return false;
            try {
              return JOB_URL_PATTERN.test(new URL(candidate.url).pathname);
            } catch {
              return false;
            }
          }).length >= 2;
        const signalCount = [
          title !== undefined,
          urlSignal,
          applySignal,
          location !== undefined,
          repeatedStructureSignal,
        ].filter(Boolean).length;
        if (title === undefined || signalCount < 2 || NON_JOB_PATTERN.test(link.text ?? "")) {
          rejected += 1;
          continue;
        }
        if (!candidates.has(jobUrl)) {
          const section =
            link.sourceSectionId === undefined
              ? undefined
              : item.sections.find((candidate) => candidate.sectionId === link.sourceSectionId);
          const descriptionText = normalizePlainText(
            section?.text,
            context.configuration.hiring.descriptionMaximumCharacters,
          );
          candidates.set(jobUrl, {
            sourceProviderId: this.id,
            sourceNativeId: link.linkId,
            title,
            ...(descriptionText === undefined ? {} : { descriptionText }),
            workplaceType: /remote/iu.test(location ?? nearby)
              ? "remote"
              : /hybrid/iu.test(location ?? nearby)
                ? "hybrid"
                : /on[- ]?site/iu.test(location ?? nearby)
                  ? "on_site"
                  : "unspecified",
            locations:
              location === undefined
                ? []
                : [{ rawText: location, ...(/remote/iu.test(location) ? { remote: true } : {}) }],
            jobUrl,
            applicationUrl: jobUrl,
            metadataText: [section?.heading, nearby].filter(Boolean).join(" ") || undefined,
            limitations: [
              "Generic careers-page extraction used a conservative two-signal rule.",
              "Departments, dates, compensation, full descriptions, and remote status may be incomplete.",
            ],
          });
        }
        if (candidates.size >= context.configuration.hiring.maximumJobsPerBoard) break;
      }
      if (candidates.size >= context.configuration.hiring.maximumJobsPerBoard) break;
    }
    const rawJobs = [...candidates.values()];
    return {
      providerId: this.id,
      board: context.board,
      rawJobs,
      requests: 0,
      pages: 0,
      durationMs: Math.max(0, Date.now() - started),
      outcome: rawJobs.length === 0 ? "zero_results" : rejected > 0 ? "partial" : "success",
      warnings: [
        ...(rejected > 0
          ? [
              `${String(rejected)} generic careers link candidate(s) failed the two-signal acceptance rule.`,
            ]
          : []),
        ...(rawJobs.length >= context.configuration.hiring.maximumJobsPerBoard
          ? ["Generic careers results were truncated at the configured per-board job limit."]
          : []),
      ],
    };
  }
}
