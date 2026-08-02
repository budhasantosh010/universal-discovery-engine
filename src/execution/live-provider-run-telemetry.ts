import { z } from "zod";
import { LIVE_PROVIDER_IDS, ProviderRuntimeModeSchema } from "../config/index.js";
import { LiveProviderExecutionRecordV1Schema } from "./live-provider-execution-record.js";

const BudgetEntrySchema = z.object({
  used: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});

export const LiveProviderRunTelemetryV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    artifactKind: z.literal("live_provider_run_telemetry.v1"),
    requestId: z.string().min(1),
    providerMode: ProviderRuntimeModeSchema,
    configurationFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    generatedAt: z.iso.datetime(),
    providerExecutions: z.array(LiveProviderExecutionRecordV1Schema),
    budget: z.object(
      Object.fromEntries(LIVE_PROVIDER_IDS.map((id) => [id, BudgetEntrySchema])) as Record<
        (typeof LIVE_PROVIDER_IDS)[number],
        typeof BudgetEntrySchema
      >,
    ),
    usage: z.object({
      tavilyRequests: z.number().int().nonnegative(),
      tavilyCredits: z.number().nonnegative(),
      braveRequests: z.number().int().nonnegative(),
      hackerNewsAlgoliaRequests: z.number().int().nonnegative(),
      hackerNewsFirebaseRequests: z.number().int().nonnegative(),
    }),
    warnings: z.array(z.string().min(1)),
  })
  .strict();

export type LiveProviderRunTelemetryV1 = z.infer<typeof LiveProviderRunTelemetryV1Schema>;

export function summarizeLiveProviderUsage(
  records: z.infer<typeof LiveProviderExecutionRecordV1Schema>[],
): LiveProviderRunTelemetryV1["usage"] {
  return {
    tavilyRequests: records
      .filter((record) => record.providerId === "tavily_search")
      .reduce((sum, record) => sum + record.attempts, 0),
    tavilyCredits: records.reduce(
      (sum, record) => sum + (record.providerUsage?.tavilyCredits ?? 0),
      0,
    ),
    braveRequests: records
      .filter((record) => record.providerId === "brave_web_search")
      .reduce((sum, record) => sum + (record.providerUsage?.braveRequests ?? 0), 0),
    hackerNewsAlgoliaRequests: records
      .filter((record) => record.providerId === "hacker_news_algolia")
      .reduce((sum, record) => sum + (record.providerUsage?.hnRequests ?? 0), 0),
    hackerNewsFirebaseRequests: records
      .filter((record) => record.providerId === "hacker_news_firebase")
      .reduce((sum, record) => sum + (record.providerUsage?.hnRequests ?? 0), 0),
  };
}
