import { canonicalizePublicUrl } from "../../../../extraction/security/url-canonicalizer.js";
import { normalizePlainText } from "../../normalization/description-text.js";
import type { PublicCompensationV1 } from "../../../contracts/hiring.js";
import { HiringAdapterError } from "../hiring-adapter-error.js";
import type {
  HiringAdapterContext,
  HiringAdapterResult,
  HiringProviderAdapter,
  RawHiringJob,
} from "../provider-types.js";

function organizationMatches(expected: string, observed: string | undefined): boolean {
  if (observed === undefined) return true;
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/gu, "");
  const left = normalize(expected);
  const right = normalize(observed);
  return left.length >= 3 && right.length >= 3 && (left.includes(right) || right.includes(left));
}

function compensation(
  price: string | undefined,
  currency: string | undefined,
): PublicCompensationV1 | undefined {
  if (price === undefined && currency === undefined) return undefined;
  const numeric = price === undefined ? undefined : Number(price.replace(/[^0-9.]/gu, ""));
  return {
    ...(numeric !== undefined && Number.isFinite(numeric) ? { minimum: numeric } : {}),
    ...(currency === undefined ? {} : { currency }),
    ...(price === undefined ? {} : { rawText: price }),
    sourceProvided: true,
    confidence: 0.6,
    limitations: [
      "JSON-LD compensation was preserved only from bounded source-provided fields; no interval or missing range was inferred.",
    ],
  };
}

export class JobPostingJsonLdAdapter implements HiringProviderAdapter {
  readonly id = "jobposting_jsonld" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    await Promise.resolve();
    const started = Date.now();
    const artifact = context.extractedContent;
    if (artifact === undefined) {
      return {
        providerId: this.id,
        board: context.board,
        rawJobs: [],
        requests: 0,
        pages: 0,
        durationMs: Math.max(0, Date.now() - started),
        outcome: "zero_results",
        warnings: ["No extracted_content.v1 artifact was available for JobPosting interpretation."],
      };
    }
    const now = context.now?.() ?? new Date();
    const rawJobs: RawHiringJob[] = [];
    let invalid = 0;
    for (const item of artifact.items) {
      const sourceUrl = item.canonicalUrl ?? item.finalUrl ?? item.requestedUrl;
      for (const entity of item.structuredData ?? []) {
        if (!entity.types.includes("JobPosting")) continue;
        const title = entity.headline ?? entity.name;
        if (title === undefined || title.trim().length === 0) {
          invalid += 1;
          continue;
        }
        if (!organizationMatches(context.board.companyNameHint, entity.hiringOrganizationName)) {
          invalid += 1;
          continue;
        }
        if (entity.validThrough !== undefined && Date.parse(entity.validThrough) < now.getTime()) {
          invalid += 1;
          continue;
        }
        let jobUrl: string;
        try {
          jobUrl = canonicalizePublicUrl(entity.url ?? sourceUrl);
        } catch {
          invalid += 1;
          continue;
        }
        const locations = (entity.jobLocationText ?? []).slice(0, 25).map((rawText) => ({
          rawText,
          ...(/remote|telecommute/iu.test(rawText) ? { remote: true } : {}),
        }));
        const descriptionText = normalizePlainText(
          entity.description,
          context.configuration.hiring.descriptionMaximumCharacters,
        );
        rawJobs.push({
          sourceProviderId: this.id,
          sourceNativeId:
            entity.id ?? `${item.extractionItemId}:${String(entity.sourceBlockIndex)}`,
          title: title.trim(),
          ...(descriptionText === undefined ? {} : { descriptionText }),
          ...(entity.employmentType?.[0] === undefined
            ? {}
            : { employmentType: entity.employmentType[0] }),
          workplaceType: locations.some((location) => location.remote === true)
            ? "remote"
            : "unspecified",
          locations,
          ...(compensation(entity.price, entity.priceCurrency) === undefined
            ? {}
            : { compensation: compensation(entity.price, entity.priceCurrency) }),
          ...(entity.datePublished === undefined ? {} : { publishedAt: entity.datePublished }),
          ...(entity.dateModified === undefined ? {} : { updatedAt: entity.dateModified }),
          ...(entity.validThrough === undefined ? {} : { validThrough: entity.validThrough }),
          jobUrl,
          limitations: [
            "JobPosting JSON-LD was interpreted from the existing bounded extracted-content contract; unavailable fields were not invented.",
          ],
        });
        if (rawJobs.length >= context.configuration.hiring.maximumJobsPerBoard) break;
      }
      if (rawJobs.length >= context.configuration.hiring.maximumJobsPerBoard) break;
    }
    if (invalid > 0 && rawJobs.length === 0) {
      throw new HiringAdapterError(
        "JOBPOSTING_JSONLD_INVALID",
        "JobPosting JSON-LD candidates were present but none passed title, organization, date, and URL validation.",
        this.id,
      );
    }
    return {
      providerId: this.id,
      board: context.board,
      rawJobs,
      requests: 0,
      pages: 0,
      durationMs: Math.max(0, Date.now() - started),
      outcome: rawJobs.length === 0 ? "zero_results" : invalid > 0 ? "partial" : "success",
      warnings:
        invalid === 0
          ? []
          : [
              `${String(invalid)} invalid or expired JobPosting JSON-LD entr${invalid === 1 ? "y was" : "ies were"} excluded.`,
            ],
    };
  }
}
