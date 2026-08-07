import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { CommunityEngagementObservationV1 } from "../../contracts/community.js";
import type { CommunityHttpClients } from "./reddit-http.js";
import type { RedditLaneAttempt } from "./types.js";
import { ProviderHttpError } from "../../../http/provider-http-error.js";

const ArcticRowSchema = z.looseObject({
  id: z.string().min(1),
  score: z.number().int().nonnegative().optional(),
  num_comments: z.number().int().nonnegative().optional(),
});
const ArcticResponseSchema = z.looseObject({ data: z.array(ArcticRowSchema) });
const cache = new Map<string, { score?: number; comments?: number }>();

export function clearArcticCacheForTests(): void {
  cache.clear();
}

export async function fetchArcticBackfill(input: {
  postIds: string[];
  clients: CommunityHttpClients;
  configuration: SourceAdapterConfiguration;
  observedAt: string;
  signal?: AbortSignal;
}): Promise<{
  observations: Map<string, CommunityEngagementObservationV1>;
  attempts: RedditLaneAttempt[];
}> {
  const observations = new Map<string, CommunityEngagementObservationV1>();
  const attempts: RedditLaneAttempt[] = [];
  if (!input.configuration.reddit.arcticEnabled) return { observations, attempts };
  const unique = [...new Set(input.postIds.filter((id) => /^[a-z0-9]+$/iu.test(id)))];
  const todo: string[] = [];
  for (const id of unique) {
    const hit = cache.get(id);
    if (hit !== undefined) {
      observations.set(id, {
        observedAt: input.observedAt,
        source: "arctic_shift_archive",
        ...(hit.score === undefined ? {} : { upvotes: hit.score }),
        ...(hit.comments === undefined ? {} : { comments: hit.comments }),
        confidence: 0.65,
        stalePossible: true,
        limitations: [
          "Archive engagement is a point-in-time snapshot and may differ from current Reddit engagement.",
        ],
      });
    } else todo.push(id);
  }
  const size = input.configuration.reddit.arcticBatchSize;
  const batches: string[][] = [];
  for (
    let index = 0;
    index < todo.length && batches.length < input.configuration.reddit.arcticMaximumBatches;
    index += size
  )
    batches.push(todo.slice(index, index + size));
  for (const [batchIndex, batch] of batches.entries()) {
    if (batchIndex > 0)
      await delay(
        input.configuration.reddit.arcticPaceMs,
        undefined,
        input.signal === undefined ? undefined : { signal: input.signal },
      );
    const started = Date.now();
    const url = `https://arctic-shift.photon-reddit.com/api/posts/ids?ids=${encodeURIComponent(batch.join(","))}`;
    try {
      const response = await input.clients.arctic.requestJson({
        providerId: "reddit_arctic_score_backfill",
        url,
        schema: ArcticResponseSchema,
        headers: { "User-Agent": input.clients.userAgent, Accept: "application/json" },
        timeoutMs: input.configuration.reddit.arcticTimeoutMs,
        maxResponseBytes: input.configuration.reddit.maximumRssResponseBytes,
        expectedContentTypes: ["application/json"],
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
      for (const row of response.data.data) {
        const id = row.id.toLowerCase();
        const entry = {
          ...(row.score === undefined ? {} : { score: row.score }),
          ...(row.num_comments === undefined ? {} : { comments: row.num_comments }),
        };
        if (cache.size < input.configuration.reddit.arcticCacheMaximum) cache.set(id, entry);
        observations.set(id, {
          observedAt: input.observedAt,
          source: "arctic_shift_archive",
          ...(row.score === undefined ? {} : { upvotes: row.score }),
          ...(row.num_comments === undefined ? {} : { comments: row.num_comments }),
          confidence: 0.65,
          stalePossible: true,
          limitations: [
            "Archive engagement is a point-in-time snapshot and may differ from current Reddit engagement.",
          ],
        });
      }
      attempts.push({
        adapterId: "reddit_arctic_score_backfill",
        attempted: true,
        requestCount: response.attempts,
        durationMs: Date.now() - started,
        rawItems: response.data.data.length,
        acceptedItems: response.data.data.length,
        outcome:
          response.data.data.length === 0
            ? "zero_results"
            : response.data.data.length < batch.length
              ? "partial"
              : "success",
      });
    } catch (error) {
      const rateLimited =
        error instanceof ProviderHttpError &&
        (error.details.statusCode === 422 || error.details.statusCode === 429);
      attempts.push({
        adapterId: "reddit_arctic_score_backfill",
        attempted: true,
        requestCount: 1,
        durationMs: Date.now() - started,
        rawItems: 0,
        acceptedItems: 0,
        outcome: rateLimited ? "rate_limited" : "failed",
        safeFailureCode: rateLimited
          ? "REDDIT_ARCTIC_RATE_LIMITED"
          : error instanceof ProviderHttpError && error.code === "PROVIDER_REQUEST_TIMEOUT"
            ? "REDDIT_ARCTIC_TIMEOUT"
            : "REDDIT_ARCTIC_UNAVAILABLE",
        safeFailureMessage: rateLimited
          ? "Arctic Shift asked the client to slow down; engagement backfill was skipped."
          : "Arctic Shift backfill was unavailable; discovery remains usable.",
      });
      break;
    }
  }
  return { observations, attempts };
}
