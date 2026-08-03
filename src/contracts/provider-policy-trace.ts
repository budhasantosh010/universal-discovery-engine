import { z } from "zod";
import { LiveProviderPolicySchema } from "../config/live-provider-config.js";
import { SearchMethodSchema } from "./search-method.js";
import { SourceZoneSchema } from "./source-zone.js";

export const ProviderPolicyAttemptOutcomeSchema = z.enum([
  "success",
  "zero_results",
  "insufficient_coverage",
  "failed",
  "blocked_by_policy",
  "budget_exhausted",
]);

export const ProviderPolicyAttemptV1Schema = z
  .object({
    providerId: z.string().min(1),
    order: z.number().int().positive(),
    attempted: z.boolean(),
    skippedReason: z.string().min(1).optional(),
    outcome: ProviderPolicyAttemptOutcomeSchema,
    acceptedResults: z.number().int().nonnegative(),
    uniqueDomains: z.number().int().nonnegative(),
    duplicateRatio: z.number().min(0).max(1),
    paid: z.boolean(),
    safeFailureCode: z.string().min(1).optional(),
  })
  .strict();

export const ProviderPolicyQueryTraceV1Schema = z
  .object({
    queryId: z.string().min(1),
    sourceZone: SourceZoneSchema,
    searchMethod: SearchMethodSchema,
    attempts: z.array(ProviderPolicyAttemptV1Schema),
    finalDecision: z.enum([
      "sufficient_free_coverage",
      "incomplete_free_coverage",
      "paid_fallback_used",
      "all_providers_failed",
    ]),
    paidFallbackReason: z.string().min(1).optional(),
  })
  .strict();

export const ProviderPolicyTraceV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    artifactKind: z.literal("provider_policy_trace.v1"),
    requestId: z.string().min(1),
    providerPolicy: LiveProviderPolicySchema,
    queries: z.array(ProviderPolicyQueryTraceV1Schema),
    paidProviderAttempted: z.boolean(),
    paidFallbackUsed: z.boolean(),
    warnings: z.array(z.string().min(1)),
  })
  .strict();
export type ProviderPolicyTraceV1 = z.infer<typeof ProviderPolicyTraceV1Schema>;
export type ProviderPolicyQueryTraceV1 = z.infer<typeof ProviderPolicyQueryTraceV1Schema>;
export type ProviderPolicyAttemptV1 = z.infer<typeof ProviderPolicyAttemptV1Schema>;
