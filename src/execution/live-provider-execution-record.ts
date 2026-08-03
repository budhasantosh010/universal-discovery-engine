import { z } from "zod";
import { LiveProviderIdSchema } from "../config/index.js";
import { SearchMethodSchema, SourceZoneSchema } from "../contracts/index.js";

export const LiveProviderExecutionRecordV1Schema = z
  .object({
    providerId: LiveProviderIdSchema,
    queryId: z.string().min(1),
    sourceZone: SourceZoneSchema,
    searchMethod: SearchMethodSchema,
    operation: z.enum(["search", "item_enrichment", "health"]),
    startedAt: z.iso.datetime(),
    completedAt: z.iso.datetime(),
    durationMs: z.number().int().nonnegative(),
    attempts: z.number().int().nonnegative(),
    statusCode: z.number().int().positive().optional(),
    resultsReceived: z.number().int().nonnegative(),
    resultsAccepted: z.number().int().nonnegative(),
    rateLimited: z.boolean(),
    success: z.boolean(),
    providerUsage: z
      .object({
        tavilyCredits: z.number().nonnegative().optional(),
        braveRequests: z.number().int().nonnegative().optional(),
        hnRequests: z.number().int().nonnegative().optional(),
        freeRequests: z.number().int().nonnegative().optional(),
      })
      .strict()
      .optional(),
    errorCode: z.string().min(1).optional(),
    safeErrorMessage: z.string().min(1).optional(),
  })
  .strict();

export type LiveProviderExecutionRecordV1 = z.infer<typeof LiveProviderExecutionRecordV1Schema>;
