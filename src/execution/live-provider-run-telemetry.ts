import { z } from "zod";
import { ProviderRuntimeModeSchema } from "../config/index.js";
import { LiveProviderExecutionRecordV1Schema } from "./live-provider-execution-record.js";

const BudgetEntrySchema = z.object({
  used: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});

const BudgetSchema = z
  .object({
    hacker_news_algolia: BudgetEntrySchema,
    hacker_news_firebase: BudgetEntrySchema,
    tavily_search: BudgetEntrySchema,
    brave_web_search: BudgetEntrySchema,
    searxng_search: BudgetEntrySchema.optional(),
    duckduckgo_html_search: BudgetEntrySchema.optional(),
    startpage_html_search: BudgetEntrySchema.optional(),
  })
  .strict();

export const LiveProviderRunTelemetryV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    artifactKind: z.literal("live_provider_run_telemetry.v1"),
    requestId: z.string().min(1),
    providerMode: ProviderRuntimeModeSchema,
    configurationFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    generatedAt: z.iso.datetime(),
    providerExecutions: z.array(LiveProviderExecutionRecordV1Schema),
    budget: BudgetSchema,
    usage: z
      .object({
        tavilyRequests: z.number().int().nonnegative(),
        tavilyCredits: z.number().nonnegative(),
        braveRequests: z.number().int().nonnegative(),
        hackerNewsAlgoliaRequests: z.number().int().nonnegative(),
        hackerNewsFirebaseRequests: z.number().int().nonnegative(),
        searxngRequests: z.number().int().nonnegative().optional(),
        duckDuckGoRequests: z.number().int().nonnegative().optional(),
        startpageRequests: z.number().int().nonnegative().optional(),
      })
      .strict(),
    warnings: z.array(z.string().min(1)),
  })
  .strict();

export type LiveProviderRunTelemetryV1 = z.infer<typeof LiveProviderRunTelemetryV1Schema>;

export function summarizeLiveProviderUsage(
  records: z.infer<typeof LiveProviderExecutionRecordV1Schema>[],
): LiveProviderRunTelemetryV1["usage"] {
  const requestCount = (providerId: string): number =>
    records
      .filter((record) => record.providerId === providerId)
      .reduce((sum, record) => sum + record.attempts, 0);
  return {
    tavilyRequests: requestCount("tavily_search"),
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
    searxngRequests: requestCount("searxng_search"),
    duckDuckGoRequests: requestCount("duckduckgo_html_search"),
    startpageRequests: requestCount("startpage_html_search"),
  };
}
