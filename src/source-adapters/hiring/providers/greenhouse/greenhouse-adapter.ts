import { z } from "zod";
import { inertHtmlToText } from "../../normalization/description-text.js";
import { HiringAdapterError, mapHiringProviderError } from "../hiring-adapter-error.js";
import type {
  HiringAdapterContext,
  HiringAdapterResult,
  HiringProviderAdapter,
  RawHiringJob,
} from "../provider-types.js";

const SlugSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/u);
const GreenhouseResponseSchema = z.looseObject({
  jobs: z.array(
    z.looseObject({
      id: z.union([z.number().int(), z.string().min(1)]),
      internal_job_id: z
        .union([z.number().int(), z.string().min(1)])
        .nullable()
        .optional(),
      title: z.string().min(1),
      updated_at: z.string().optional(),
      location: z.looseObject({ name: z.string().optional() }).optional(),
      absolute_url: z.url(),
      language: z.string().optional(),
      content: z.string().optional(),
      departments: z.array(z.looseObject({ name: z.string().optional() })).optional(),
      offices: z
        .array(
          z.looseObject({
            name: z.string().nullable().optional(),
            location: z.string().nullable().optional(),
          }),
        )
        .optional(),
    }),
  ),
  meta: z.looseObject({ total: z.number().int().nonnegative().optional() }).optional(),
});

function isoDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

export class GreenhousePublicJobsAdapter implements HiringProviderAdapter {
  readonly id = "greenhouse_public_jobs" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    const started = Date.now();
    const parsedSlug = SlugSchema.safeParse(context.board.boardSlug);
    if (!parsedSlug.success) {
      throw new HiringAdapterError(
        "GREENHOUSE_BOARD_TOKEN_INVALID",
        "The Greenhouse board token is invalid.",
        this.id,
      );
    }
    try {
      const response = await context.client.requestJson({
        providerId: this.id,
        url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(parsedSlug.data)}/jobs?content=true`,
        schema: GreenhouseResponseSchema,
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
        .map((job) => {
          const descriptionText = inertHtmlToText(
            job.content,
            context.configuration.hiring.descriptionMaximumCharacters,
          );
          const locationNames = [
            job.location?.name,
            ...(job.offices ?? []).flatMap((office) => [office.location, office.name]),
          ].filter(
            (value): value is string => typeof value === "string" && value.trim().length > 0,
          );
          const department = (job.departments ?? [])
            .map((value) => value.name?.trim())
            .filter((value): value is string => Boolean(value))
            .join(" / ");
          return {
            sourceProviderId: this.id,
            sourceNativeId: String(job.id),
            title: job.title.trim(),
            ...(descriptionText === undefined ? {} : { descriptionText }),
            ...(department.length === 0 ? {} : { department }),
            workplaceType: /remote/iu.test(locationNames.join(" ")) ? "remote" : "unspecified",
            locations: [...new Set(locationNames)].slice(0, 25).map((rawText) => ({
              rawText,
              ...(/remote/iu.test(rawText) ? { remote: true } : {}),
            })),
            ...(isoDate(job.updated_at) === undefined
              ? {}
              : { updatedAt: isoDate(job.updated_at) }),
            jobUrl: job.absolute_url,
            applicationUrl: job.absolute_url,
            metadataText: [job.language, department].filter(Boolean).join(" ") || undefined,
            limitations: [
              "Greenhouse exposes the public posting update time, not necessarily the original publication time.",
            ],
          } satisfies RawHiringJob;
        })
        .filter((job) => job.title.length > 0);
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
            ? ["Greenhouse results were truncated at the configured per-board job limit."]
            : [],
      };
    } catch (error) {
      throw mapHiringProviderError(this.id, error);
    }
  }
}
