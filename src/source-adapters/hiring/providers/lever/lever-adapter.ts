import { z } from "zod";
import { normalizePlainText } from "../../normalization/description-text.js";
import type { PublicCompensationV1 } from "../../../contracts/hiring.js";
import { HiringAdapterError, mapHiringProviderError } from "../hiring-adapter-error.js";
import type {
  HiringAdapterContext,
  HiringAdapterResult,
  HiringProviderAdapter,
  RawHiringJob,
} from "../provider-types.js";

const SiteSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/u);
const LeverJobSchema = z.looseObject({
  id: z.string().min(1),
  text: z.string().min(1),
  categories: z
    .looseObject({
      location: z.string().optional(),
      allLocations: z.array(z.string()).optional(),
      commitment: z.string().optional(),
      team: z.string().optional(),
      department: z.string().optional(),
    })
    .optional(),
  country: z.string().optional(),
  descriptionPlain: z.string().optional(),
  openingPlain: z.string().optional(),
  additionalPlain: z.string().optional(),
  lists: z
    .array(
      z.looseObject({
        text: z.string().optional(),
        content: z.string().optional(),
      }),
    )
    .optional(),
  hostedUrl: z.url(),
  applyUrl: z.url().optional(),
  workplaceType: z.string().optional(),
  salaryRange: z
    .looseObject({
      min: z.number().optional(),
      max: z.number().optional(),
      currency: z.string().optional(),
      interval: z.string().optional(),
    })
    .optional(),
  salaryDescriptionPlain: z.string().optional(),
  createdAt: z.union([z.number(), z.string()]).optional(),
});
const LeverResponseSchema = z.array(LeverJobSchema);

function isoDate(value: string | number | undefined): string | undefined {
  if (value === undefined) return undefined;
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  const milliseconds =
    typeof value === "number" && value < 10_000_000_000 ? value * 1_000 : timestamp;
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : undefined;
}

function workplace(value: string | undefined, locations: string[]): RawHiringJob["workplaceType"] {
  const normalized = value?.toLowerCase().replace(/[\s-]+/gu, "_");
  if (normalized === "hybrid") return "hybrid";
  if (normalized === "on_site" || normalized === "onsite") return "on_site";
  if (normalized === "remote") return "remote";
  return locations.some((location) => /remote/iu.test(location)) ? "remote" : "unspecified";
}

function compensation(job: z.infer<typeof LeverJobSchema>): PublicCompensationV1 | undefined {
  const rawText = normalizePlainText(job.salaryDescriptionPlain, 5_000);
  if (job.salaryRange === undefined && rawText === undefined) return undefined;
  return {
    ...(job.salaryRange?.min === undefined ? {} : { minimum: job.salaryRange.min }),
    ...(job.salaryRange?.max === undefined ? {} : { maximum: job.salaryRange.max }),
    ...(job.salaryRange?.currency === undefined ? {} : { currency: job.salaryRange.currency }),
    ...(job.salaryRange?.interval === undefined ? {} : { interval: job.salaryRange.interval }),
    ...(rawText === undefined ? {} : { rawText }),
    sourceProvided: true,
    confidence: 0.85,
    limitations: [
      "Lever compensation was preserved only when explicitly provided by the public posting.",
    ],
  };
}

export class LeverPublicJobsAdapter implements HiringProviderAdapter {
  readonly id = "lever_public_jobs" as const;

  async retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult> {
    const started = Date.now();
    const site = SiteSchema.safeParse(context.board.boardSlug);
    if (!site.success) {
      throw new HiringAdapterError(
        "LEVER_SITE_INVALID",
        "The Lever site identifier is invalid.",
        this.id,
      );
    }
    const region = context.board.providerRegion ?? "global";
    if (!(region === "global" || region === "eu")) {
      throw new HiringAdapterError(
        "LEVER_REGION_INVALID",
        "The Lever region must be global or eu.",
        this.id,
      );
    }
    const apiHost = region === "eu" ? "api.eu.lever.co" : "api.lever.co";
    const pageSize = Math.min(100, context.configuration.hiring.maximumJobsPerBoard);
    const maximumPages = 3;
    const raw: z.infer<typeof LeverJobSchema>[] = [];
    let requests = 0;
    let pages = 0;
    try {
      for (
        let page = 0;
        page < maximumPages && raw.length < context.configuration.hiring.maximumJobsPerBoard;
        page += 1
      ) {
        const response = await context.client.requestJson({
          providerId: this.id,
          url: `https://${apiHost}/v0/postings/${encodeURIComponent(site.data)}?mode=json&skip=${String(page * pageSize)}&limit=${String(pageSize)}`,
          schema: LeverResponseSchema,
          expectedContentTypes: ["application/json", "text/json"],
          timeoutMs: context.configuration.hiring.providerTimeoutMs,
          maxResponseBytes: Math.min(20_000_000, Math.max(1_000_000, pageSize * 120_000)),
          ...(context.signal === undefined ? {} : { signal: context.signal }),
        });
        requests += response.attempts;
        pages += 1;
        raw.push(...response.data);
        if (response.data.length < pageSize || response.data.length === 0) break;
      }
      const byNativeId = new Map<string, z.infer<typeof LeverJobSchema>>();
      for (const job of raw) if (!byNativeId.has(job.id)) byNativeId.set(job.id, job);
      const selected = [...byNativeId.values()].slice(
        0,
        context.configuration.hiring.maximumJobsPerBoard,
      );
      const rawJobs: RawHiringJob[] = selected.map((job) => {
        const locations = [
          ...new Set(
            [
              ...(job.categories?.allLocations ?? []),
              ...(job.categories?.location === undefined ? [] : [job.categories.location]),
            ]
              .map((value) => value.trim())
              .filter(Boolean),
          ),
        ].slice(0, 25);
        const descriptionText = normalizePlainText(
          [
            job.descriptionPlain,
            job.openingPlain,
            job.additionalPlain,
            ...(job.lists ?? []).map((entry) => `${entry.text ?? ""}\n${entry.content ?? ""}`),
          ]
            .filter(Boolean)
            .join("\n\n"),
          context.configuration.hiring.descriptionMaximumCharacters,
        );
        return {
          sourceProviderId: this.id,
          sourceNativeId: job.id,
          title: job.text.trim(),
          ...(descriptionText === undefined ? {} : { descriptionText }),
          ...(job.categories?.department?.trim()
            ? { department: job.categories.department.trim() }
            : {}),
          ...(job.categories?.team?.trim() ? { team: job.categories.team.trim() } : {}),
          ...(job.categories?.commitment?.trim()
            ? { employmentType: job.categories.commitment.trim() }
            : {}),
          workplaceType: workplace(job.workplaceType, locations),
          locations: locations.map((rawText) => ({
            rawText,
            ...(job.country === undefined ? {} : { country: job.country }),
            ...(/remote/iu.test(rawText) ? { remote: true } : {}),
          })),
          ...(compensation(job) === undefined ? {} : { compensation: compensation(job) }),
          ...(isoDate(job.createdAt) === undefined ? {} : { publishedAt: isoDate(job.createdAt) }),
          jobUrl: job.hostedUrl,
          ...(job.applyUrl === undefined ? {} : { applicationUrl: job.applyUrl }),
          metadataText:
            [
              job.categories?.department,
              job.categories?.team,
              job.categories?.commitment,
              job.workplaceType,
            ]
              .filter((value): value is string => Boolean(value))
              .join(" ") || undefined,
          limitations: [
            "Lever exposes only currently published public postings through this adapter.",
          ],
        } satisfies RawHiringJob;
      });
      return {
        providerId: this.id,
        board: context.board,
        rawJobs,
        requests,
        pages,
        durationMs: Math.max(0, Date.now() - started),
        outcome: rawJobs.length === 0 ? "zero_results" : "success",
        warnings: [
          ...(raw.length !== byNativeId.size
            ? ["Duplicate Lever IDs were removed before normalization."]
            : []),
          ...(pages === maximumPages && raw.length >= pageSize * maximumPages
            ? ["LEVER_PAGINATION_LIMIT_REACHED: the three-page safety limit was reached."]
            : []),
        ],
      };
    } catch (error) {
      throw mapHiringProviderError(this.id, error);
    }
  }
}
