import { z } from "zod";
import { inertHtmlToText, normalizePlainText } from "../../normalization/description-text.js";
import type { PublicCompensationV1 } from "../../../contracts/hiring.js";
import { HiringAdapterError, mapHiringProviderError } from "../hiring-adapter-error.js";
import type {
  HiringAdapterContext,
  HiringAdapterResult,
  HiringProviderAdapter,
  RawHiringJob,
} from "../provider-types.js";

const CompanySchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/u);
const LocationSchema = z.looseObject({
  city: z.string().optional(),
  region: z.string().optional(),
  country: z.string().optional(),
  countryCode: z.string().optional(),
  remote: z.boolean().optional(),
});
const PostingSchema = z.looseObject({
  id: z.union([z.string(), z.number()]),
  uuid: z.string().optional(),
  name: z.string().optional(),
  title: z.string().optional(),
  company: z
    .looseObject({ name: z.string().optional(), identifier: z.string().optional() })
    .optional(),
  department: z
    .looseObject({ label: z.string().optional(), name: z.string().optional() })
    .optional(),
  location: LocationSchema.optional(),
  releasedDate: z.string().optional(),
  publicationDate: z.string().optional(),
  ref: z.url().optional(),
  jobAdUrl: z.url().optional(),
  applyUrl: z.url().optional(),
  typeOfEmployment: z.looseObject({ label: z.string().optional() }).optional(),
  jobAd: z
    .looseObject({
      sections: z
        .looseObject({
          companyDescription: z.looseObject({ text: z.string().optional() }).optional(),
          jobDescription: z.looseObject({ text: z.string().optional() }).optional(),
          qualifications: z.looseObject({ text: z.string().optional() }).optional(),
          additionalInformation: z.looseObject({ text: z.string().optional() }).optional(),
        })
        .optional(),
    })
    .optional(),
  compensation: z
    .looseObject({
      min: z.number().optional(),
      max: z.number().optional(),
      currency: z.string().optional(),
      period: z.string().optional(),
      description: z.string().optional(),
    })
    .optional(),
});
const PostingListSchema = z.looseObject({
  content: z.array(PostingSchema).optional(),
  postings: z.array(PostingSchema).optional(),
  totalFound: z.number().int().nonnegative().optional(),
  totalElements: z.number().int().nonnegative().optional(),
});

function isoDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function compensation(
  value: z.infer<typeof PostingSchema>["compensation"],
): PublicCompensationV1 | undefined {
  if (value === undefined) return undefined;
  const rawText = normalizePlainText(value.description, 5_000);
  if (value.min === undefined && value.max === undefined && rawText === undefined) return undefined;
  return {
    ...(value.min === undefined ? {} : { minimum: value.min }),
    ...(value.max === undefined ? {} : { maximum: value.max }),
    ...(value.currency === undefined ? {} : { currency: value.currency }),
    ...(value.period === undefined ? {} : { interval: value.period }),
    ...(rawText === undefined ? {} : { rawText }),
    sourceProvided: true,
    confidence: 0.8,
    limitations: [
      "SmartRecruiters compensation is preserved only when exposed by the public posting response.",
    ],
  };
}

function postingUrl(company: string, posting: z.infer<typeof PostingSchema>): string {
  return (
    posting.jobAdUrl ??
    posting.ref ??
    `https://careers.smartrecruiters.com/${encodeURIComponent(company)}/${encodeURIComponent(String(posting.uuid ?? posting.id))}`
  );
}

export class SmartRecruitersPostingApiAdapter implements HiringProviderAdapter {
  readonly id = "smartrecruiters_posting_api" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    const started = Date.now();
    const company = CompanySchema.safeParse(context.board.boardSlug);
    if (!company.success) {
      throw new HiringAdapterError(
        "SMARTRECRUITERS_COMPANY_INVALID",
        "The SmartRecruiters company identifier is invalid.",
        this.id,
      );
    }
    const apiKey = context.configuration.smartRecruiters.apiKey;
    if (!context.configuration.hiring.allowAuthenticatedFree || apiKey === undefined) {
      return {
        providerId: this.id,
        board: context.board,
        rawJobs: [],
        requests: 0,
        pages: 0,
        durationMs: Math.max(0, Date.now() - started),
        outcome: "auth_missing",
        warnings: [
          "SMARTRECRUITERS_AUTH_MISSING: authenticated Posting API was skipped and public fallbacks remain available.",
        ],
      };
    }
    const headers = { "X-SmartToken": apiKey, Accept: "application/json" };
    let requests = 0;
    let pages = 0;
    const postings: z.infer<typeof PostingSchema>[] = [];
    try {
      for (
        let page = 0;
        page < 3 && postings.length < context.configuration.hiring.maximumJobsPerBoard;
        page += 1
      ) {
        const limit = Math.min(
          100,
          context.configuration.hiring.maximumJobsPerBoard - postings.length,
        );
        const response = await context.client.requestJson({
          providerId: this.id,
          url: `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company.data)}/postings?limit=${String(limit)}&offset=${String(page * limit)}`,
          headers,
          schema: PostingListSchema,
          expectedContentTypes: ["application/json", "text/json"],
          timeoutMs: context.configuration.hiring.providerTimeoutMs,
          maxResponseBytes: 10_000_000,
          ...(context.signal === undefined ? {} : { signal: context.signal }),
        });
        requests += response.attempts;
        pages += 1;
        const current = response.data.content ?? response.data.postings ?? [];
        postings.push(...current);
        if (current.length < limit || current.length === 0) break;
      }
      const enriched: z.infer<typeof PostingSchema>[] = [];
      const detailBudget = Math.max(0, 6 - requests);
      for (const [index, posting] of postings.entries()) {
        if (index >= detailBudget || posting.jobAd?.sections?.jobDescription?.text !== undefined) {
          enriched.push(posting);
          continue;
        }
        const postingId = String(posting.uuid ?? posting.id);
        const detail = await context.client.requestJson({
          providerId: this.id,
          url: `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company.data)}/postings/${encodeURIComponent(postingId)}`,
          headers,
          schema: PostingSchema,
          expectedContentTypes: ["application/json", "text/json"],
          timeoutMs: context.configuration.hiring.providerTimeoutMs,
          maxResponseBytes: 2_000_000,
          ...(context.signal === undefined ? {} : { signal: context.signal }),
        });
        requests += detail.attempts;
        enriched.push(detail.data);
      }
      const rawJobs: RawHiringJob[] = enriched
        .slice(0, context.configuration.hiring.maximumJobsPerBoard)
        .flatMap((posting) => {
          const title = posting.title ?? posting.name;
          if (title === undefined || title.trim().length === 0) return [];
          const sections = posting.jobAd?.sections;
          const descriptionText = inertHtmlToText(
            [
              sections?.jobDescription?.text,
              sections?.qualifications?.text,
              sections?.additionalInformation?.text,
            ]
              .filter(Boolean)
              .join("\n\n"),
            context.configuration.hiring.descriptionMaximumCharacters,
          );
          const locationText = [
            posting.location?.city,
            posting.location?.region,
            posting.location?.country,
          ]
            .filter((value): value is string => Boolean(value))
            .join(", ");
          const department = posting.department?.label ?? posting.department?.name;
          return [
            {
              sourceProviderId: this.id,
              sourceNativeId: String(posting.uuid ?? posting.id),
              title: title.trim(),
              ...(descriptionText === undefined ? {} : { descriptionText }),
              ...(department ? { department: department.trim() } : {}),
              ...(posting.typeOfEmployment?.label === undefined
                ? {}
                : { employmentType: posting.typeOfEmployment.label }),
              workplaceType: posting.location?.remote === true ? "remote" : "unspecified",
              locations:
                locationText.length === 0
                  ? []
                  : [
                      {
                        rawText: locationText,
                        ...(posting.location?.city === undefined
                          ? {}
                          : { city: posting.location.city }),
                        ...(posting.location?.region === undefined
                          ? {}
                          : { region: posting.location.region }),
                        ...(posting.location?.country === undefined
                          ? {}
                          : { country: posting.location.country }),
                        ...(posting.location?.countryCode === undefined
                          ? {}
                          : { countryCode: posting.location.countryCode.toUpperCase() }),
                        ...(posting.location?.remote === true ? { remote: true } : {}),
                      },
                    ],
              ...(context.configuration.hiring.includePublicCompensation &&
              compensation(posting.compensation) !== undefined
                ? { compensation: compensation(posting.compensation) }
                : {}),
              ...(isoDate(posting.publicationDate ?? posting.releasedDate) === undefined
                ? {}
                : { publishedAt: isoDate(posting.publicationDate ?? posting.releasedDate) }),
              jobUrl: postingUrl(company.data, posting),
              ...(posting.applyUrl === undefined ? {} : { applicationUrl: posting.applyUrl }),
              requirementsText: inertHtmlToText(sections?.qualifications?.text, 20_000),
              metadataText:
                [posting.company?.name, posting.department?.label, posting.typeOfEmployment?.label]
                  .filter((value): value is string => Boolean(value))
                  .join(" ") || undefined,
              limitations: [
                "Only public Posting API fields were normalized; candidate and application APIs were not called.",
              ],
            } satisfies RawHiringJob,
          ];
        });
      return {
        providerId: this.id,
        board: context.board,
        rawJobs,
        requests,
        pages,
        durationMs: Math.max(0, Date.now() - started),
        outcome: rawJobs.length === 0 ? "zero_results" : "success",
        warnings: [],
      };
    } catch (error) {
      throw mapHiringProviderError(this.id, error);
    }
  }
}
