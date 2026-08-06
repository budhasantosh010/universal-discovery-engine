import { z } from "zod";

export const ProviderHealthStateSchema = z.enum([
  "healthy",
  "degraded",
  "unconfigured",
  "dependency_missing",
  "auth_missing",
  "auth_failed",
  "rate_limited",
  "network_blocked",
  "challenge_detected",
  "schema_drift",
  "timeout",
  "invalid_response",
  "manual_required",
  "target_required",
  "board_not_found",
  "unknown_failure",
]);
export type ProviderHealthState = z.infer<typeof ProviderHealthStateSchema>;

export const ProviderDoctorCheckV1Schema = z
  .object({
    id: z.string().min(1),
    passed: z.boolean(),
    safeMessage: z.string().min(1),
  })
  .strict();

export const ProviderDoctorResultV1Schema = z
  .object({
    providerId: z.string().min(1),
    configured: z.boolean(),
    available: z.boolean(),
    reachable: z.boolean().optional(),
    healthState: ProviderHealthStateSchema,
    checks: z.array(ProviderDoctorCheckV1Schema),
    liveProbePerformed: z.boolean(),
    paidRequestConsumed: z.boolean(),
    latencyMs: z.number().int().nonnegative().optional(),
    responseStatus: z.number().int().positive().optional(),
    safeError: z.string().min(1).optional(),
    suggestedFixes: z.array(z.string().min(1)),
  })
  .strict();
export type ProviderDoctorResultV1 = z.infer<typeof ProviderDoctorResultV1Schema>;

export const ProviderHealthReportV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    artifactKind: z.literal("provider_health_report.v1"),
    generatedAt: z.iso.datetime(),
    mode: z.enum(["configuration_only", "free_live_probe", "paid_live_probe"]),
    providers: z.array(ProviderDoctorResultV1Schema),
    healthyProviders: z.array(z.string().min(1)),
    degradedProviders: z.array(z.string().min(1)),
    unavailableProviders: z.array(z.string().min(1)),
    paidRequestsConsumed: z.number().int().nonnegative(),
    warnings: z.array(z.string().min(1)),
  })
  .strict();
export type ProviderHealthReportV1 = z.infer<typeof ProviderHealthReportV1Schema>;
