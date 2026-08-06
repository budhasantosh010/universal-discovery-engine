import { z } from "zod";
import { inertHtmlToText, normalizePlainText } from "../../normalization/description-text.js";
import { HiringAdapterError, mapHiringProviderError } from "../hiring-adapter-error.js";
import type {
  HiringAdapterContext,
  HiringAdapterResult,
  HiringProviderAdapter,
  RawHiringJob,
} from "../provider-types.js";

const SubdomainSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/u);
const WorkableResponseSchema = z.looseObject({
  name: z.string().optional(),
  description: z.string().optional(),
  jobs: z.array(
    z.looseObject({
      title: z.string().min(1),
      code: z.union([z.string(), z.number()]).optional(),
      shortcode: z.union([z.string(), z.number()]).optional(),
      country: z.string().optional(),
      state: z.string().optional(),
      city: z.string().optional(),
      department: z.string().optional(),
      telecommuting: z.boolean().optional(),
      published_on: z.string().optional(),
      created_at: z.string().optional(),
      url: z.url().optional(),
      application_url: z.url().optional(),
      shortlink: z.url().optional(),
      description: z.string().optional(),
      employment_type: z.string().optional(),
      industry: z.string().optional(),
      function: z.string().optional(),
      experience: z.string().optional(),
      education: z.string().optional(),
      workplace_type: z.string().optional(),
    }),
  ),
});

function isoDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function workplace(input: {
  telecommuting?: boolean | undefined;
  workplace_type?: string | undefined;
}): RawHiringJob["workplaceType"] {
  const normalized = input.workplace_type?.toLowerCase().replace(/[\s-]+/gu, "_");
  if (input.telecommuting === true || normalized === "remote") return "remote";
  if (normalized === "hybrid") return "hybrid";
  if (normalized === "on_site" || normalized === "onsite") return "on_site";
  return "unspecified";
}

export class WorkablePublicJobsAdapter implements HiringProviderAdapter {
  readonly id = "workable_public_jobs" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    const started = Date.now();
    const subdomain = SubdomainSchema.safeParse(context.board.boardSlug);
    if (!subdomain.success) {
      throw new HiringAdapterError(
        "WORKABLE_SUBDOMAIN_INVALID",
        "The Workable subdomain is invalid.",
        this.id,
      );
    }
    try {
      const response = await context.client.requestJson({
        providerId: this.id,
        url: `https://www.workable.com/api/accounts/${encodeURIComponent(subdomain.data)}?details=true`,
        schema: WorkableResponseSchema,
        expectedContentTypes: ["application/json", "text/json"],
        timeoutMs: context.configuration.hiring.providerTimeoutMs,
        maxResponseBytes: Math.min(
          20_000_000,
          Math.max(1_000_000, context.configuration.hiring.maximumJobsPerBoard * 100_000),
        ),
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
      const rawJobs: RawHiringJob[] = response.data.jobs
        .slice(0, context.configuration.hiring.maximumJobsPerBoard)
        .flatMap((job) => {
          const jobUrl = job.application_url ?? job.shortlink ?? job.url;
          if (jobUrl === undefined) return [];
          const rawLocation = [job.city, job.state, job.country]
            .map((value) => value?.trim())
            .filter((value): value is string => Boolean(value))
            .join(", ");
          const descriptionText =
            inertHtmlToText(
              job.description,
              context.configuration.hiring.descriptionMaximumCharacters,
            ) ??
            normalizePlainText(
              job.description,
              context.configuration.hiring.descriptionMaximumCharacters,
            );
          return [
            {
              sourceProviderId: this.id,
              sourceNativeId: String(job.shortcode ?? job.code ?? jobUrl),
              title: job.title.trim(),
              ...(descriptionText === undefined ? {} : { descriptionText }),
              ...(job.department?.trim() ? { department: job.department.trim() } : {}),
              ...(job.function?.trim() ? { function: job.function.trim() } : {}),
              ...(job.employment_type?.trim()
                ? { employmentType: job.employment_type.trim() }
                : {}),
              workplaceType: workplace(job),
              locations:
                rawLocation.length === 0
                  ? []
                  : [
                      {
                        rawText: rawLocation,
                        ...(job.city === undefined ? {} : { city: job.city }),
                        ...(job.state === undefined ? {} : { region: job.state }),
                        ...(job.country === undefined ? {} : { country: job.country }),
                        ...(job.telecommuting === true ? { remote: true } : {}),
                      },
                    ],
              ...(isoDate(job.published_on) === undefined
                ? {}
                : { publishedAt: isoDate(job.published_on) }),
              ...(isoDate(job.created_at) === undefined
                ? {}
                : { updatedAt: isoDate(job.created_at) }),
              jobUrl,
              ...(job.url === undefined ? {} : { applicationUrl: job.url }),
              requirementsText:
                [job.experience, job.education].filter(Boolean).join(" ") || undefined,
              metadataText:
                [job.industry, job.function, job.experience, job.education, job.workplace_type]
                  .filter((value): value is string => Boolean(value))
                  .join(" ") || undefined,
              limitations: [
                "Only Workable's public account endpoint was used; private SPI data was not accessed.",
              ],
            } satisfies RawHiringJob,
          ];
        });
      return {
        providerId: this.id,
        board: context.board,
        rawJobs,
        requests: response.attempts,
        pages: 1,
        durationMs: Math.max(0, Date.now() - started),
        outcome: rawJobs.length === 0 ? "zero_results" : "success",
        warnings:
          response.data.jobs.length > context.configuration.hiring.maximumJobsPerBoard
            ? ["Workable results were truncated at the configured per-board job limit."]
            : [],
      };
    } catch (error) {
      throw mapHiringProviderError(this.id, error);
    }
  }
}
