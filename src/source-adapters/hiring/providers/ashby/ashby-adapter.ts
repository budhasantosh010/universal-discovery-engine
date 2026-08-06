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

const BoardNameSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/u);
const AshbyPostalAddressSchema = z.looseObject({
  addressLocality: z.string().nullable().optional(),
  addressRegion: z.string().nullable().optional(),
  addressCountry: z.string().nullable().optional(),
});
const AshbyAddressSchema = z.looseObject({
  addressLocality: z.string().nullable().optional(),
  addressRegion: z.string().nullable().optional(),
  addressCountry: z.string().nullable().optional(),
  postalAddress: AshbyPostalAddressSchema.nullable().optional(),
});
const AshbyResponseSchema = z.looseObject({
  apiVersion: z.union([z.string(), z.number()]).optional(),
  jobs: z.array(
    z.looseObject({
      id: z.union([z.string(), z.number()]).optional(),
      title: z.string().min(1),
      location: z.string().nullable().optional(),
      secondaryLocations: z
        .array(
          z.looseObject({
            location: z.string().nullable().optional(),
            address: AshbyAddressSchema.nullable().optional(),
          }),
        )
        .nullable()
        .optional(),
      department: z.string().nullable().optional(),
      team: z.string().nullable().optional(),
      isListed: z.boolean().optional(),
      isRemote: z.boolean().optional(),
      workplaceType: z.string().nullable().optional(),
      descriptionHtml: z.string().nullable().optional(),
      descriptionPlain: z.string().nullable().optional(),
      publishedAt: z.string().nullable().optional(),
      employmentType: z.string().nullable().optional(),
      address: AshbyAddressSchema.nullable().optional(),
      jobUrl: z.url(),
      applyUrl: z.url().nullable().optional(),
      compensation: z
        .looseObject({
          compensationTierSummary: z.string().nullable().optional(),
          scrapeableCompensationSalarySummary: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    }),
  ),
});

function isoDate(value: string | null | undefined): string | undefined {
  if (value == null) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function addressPart(
  address:
    | {
        addressLocality?: string | null | undefined;
        addressRegion?: string | null | undefined;
        addressCountry?: string | null | undefined;
        postalAddress?:
          | {
              addressLocality?: string | null | undefined;
              addressRegion?: string | null | undefined;
              addressCountry?: string | null | undefined;
            }
          | null
          | undefined;
      }
    | null
    | undefined,
  key: "addressLocality" | "addressRegion" | "addressCountry",
): string | undefined {
  return address?.[key] ?? address?.postalAddress?.[key] ?? undefined;
}

function workplace(value: {
  isRemote?: boolean | undefined;
  workplaceType?: string | null | undefined;
  location?: string | null | undefined;
}): RawHiringJob["workplaceType"] {
  const normalized = value.workplaceType?.toLowerCase().replace(/[\s-]+/gu, "_");
  if (value.isRemote === true || normalized === "remote" || /remote/iu.test(value.location ?? ""))
    return "remote";
  if (normalized === "hybrid") return "hybrid";
  if (normalized === "on_site" || normalized === "onsite") return "on_site";
  return "unspecified";
}

function compensation(
  input:
    | {
        compensationTierSummary?: string | null | undefined;
        scrapeableCompensationSalarySummary?: string | null | undefined;
      }
    | null
    | undefined,
): PublicCompensationV1 | undefined {
  const rawText = normalizePlainText(
    input?.scrapeableCompensationSalarySummary ?? input?.compensationTierSummary ?? undefined,
    5_000,
  );
  return rawText === undefined
    ? undefined
    : {
        rawText,
        sourceProvided: true,
        confidence: 0.8,
        limitations: [
          "Ashby compensation is preserved as source-provided public text; no missing values were estimated.",
        ],
      };
}

export class AshbyPublicJobsAdapter implements HiringProviderAdapter {
  readonly id = "ashby_public_jobs" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    const started = Date.now();
    const boardName = BoardNameSchema.safeParse(context.board.boardSlug);
    if (!boardName.success) {
      throw new HiringAdapterError(
        "ASHBY_BOARD_NAME_INVALID",
        "The Ashby board name is invalid.",
        this.id,
      );
    }
    try {
      const response = await context.client.requestJson({
        providerId: this.id,
        url: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardName.data)}${
          context.configuration.hiring.includePublicCompensation ? "?includeCompensation=true" : ""
        }`,
        schema: AshbyResponseSchema,
        expectedContentTypes: ["application/json", "text/json"],
        timeoutMs: context.configuration.hiring.providerTimeoutMs,
        maxResponseBytes: Math.min(
          20_000_000,
          Math.max(1_000_000, context.configuration.hiring.maximumJobsPerBoard * 100_000),
        ),
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
      const listed = response.data.jobs.filter((job) => job.isListed !== false);
      const rawJobs: RawHiringJob[] = listed
        .slice(0, context.configuration.hiring.maximumJobsPerBoard)
        .map((job) => {
          const descriptionText =
            normalizePlainText(
              job.descriptionPlain ?? undefined,
              context.configuration.hiring.descriptionMaximumCharacters,
            ) ??
            inertHtmlToText(
              job.descriptionHtml ?? undefined,
              context.configuration.hiring.descriptionMaximumCharacters,
            );
          const secondary = (job.secondaryLocations ?? []).flatMap((location) => {
            const city = addressPart(location.address, "addressLocality");
            const region = addressPart(location.address, "addressRegion");
            const country = addressPart(location.address, "addressCountry");
            const rawText =
              location.location?.trim() || [city, region, country].filter(Boolean).join(", ");
            return rawText.length === 0
              ? []
              : [
                  {
                    rawText,
                    ...(city === undefined ? {} : { city }),
                    ...(region === undefined ? {} : { region }),
                    ...(country === undefined ? {} : { country }),
                  },
                ];
          });
          const city = addressPart(job.address, "addressLocality");
          const region = addressPart(job.address, "addressRegion");
          const country = addressPart(job.address, "addressCountry");
          const primaryText =
            job.location?.trim() || [city, region, country].filter(Boolean).join(", ");
          const locations = [
            ...(primaryText.length === 0
              ? []
              : [
                  {
                    rawText: primaryText,
                    ...(city === undefined ? {} : { city }),
                    ...(region === undefined ? {} : { region }),
                    ...(country === undefined ? {} : { country }),
                    ...(job.isRemote === true ? { remote: true } : {}),
                  },
                ]),
            ...secondary,
          ].slice(0, 25);
          return {
            sourceProviderId: this.id,
            ...(job.id === undefined ? {} : { sourceNativeId: String(job.id) }),
            title: job.title.trim(),
            ...(descriptionText === undefined ? {} : { descriptionText }),
            ...(job.department?.trim() ? { department: job.department.trim() } : {}),
            ...(job.team?.trim() ? { team: job.team.trim() } : {}),
            ...(job.employmentType?.trim() ? { employmentType: job.employmentType.trim() } : {}),
            workplaceType: workplace(job),
            locations,
            ...(context.configuration.hiring.includePublicCompensation &&
            compensation(job.compensation) !== undefined
              ? { compensation: compensation(job.compensation) }
              : {}),
            ...(isoDate(job.publishedAt) === undefined
              ? {}
              : { publishedAt: isoDate(job.publishedAt) }),
            jobUrl: job.jobUrl,
            ...(job.applyUrl == null ? {} : { applicationUrl: job.applyUrl }),
            metadataText:
              [job.department, job.team, job.employmentType, job.workplaceType]
                .filter((value): value is string => Boolean(value))
                .join(" ") || undefined,
            limitations: [
              "Only Ashby postings not explicitly marked isListed=false were retained.",
            ],
          } satisfies RawHiringJob;
        });
      return {
        providerId: this.id,
        board: context.board,
        rawJobs,
        requests: response.attempts,
        pages: 1,
        durationMs: Math.max(0, Date.now() - started),
        outcome: rawJobs.length === 0 ? "zero_results" : "success",
        warnings: [
          ...(response.data.jobs.length - listed.length > 0
            ? [
                `${String(response.data.jobs.length - listed.length)} unlisted Ashby posting(s) were excluded.`,
              ]
            : []),
          ...(listed.length > context.configuration.hiring.maximumJobsPerBoard
            ? ["Ashby results were truncated at the configured per-board job limit."]
            : []),
        ],
      };
    } catch (error) {
      throw mapHiringProviderError(this.id, error);
    }
  }
}
