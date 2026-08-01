import { z } from "zod";
import { CoverageReportV2Schema } from "./coverage-report.js";
import { DiscoveryModeSchema } from "./discovery-mode.js";
import { NormalizedDiscoveryResultV2Schema } from "./normalized-discovery-result.js";
import { ProviderBreakdownV2Schema } from "./provider-breakdown.js";

export const SearchResultsArtifactV2Schema = z
  .object({
    schemaVersion: z.literal("2.0"),
    artifactKind: z.literal("search_results.v2"),
    requestId: z.string().min(1),
    discoveryGoal: z.string().min(1),
    discoveryMode: DiscoveryModeSchema,
    domainPackIds: z.array(z.string().min(1)),
    summary: z.object({
      queriesPlanned: z.number().int().min(0),
      queriesExecuted: z.number().int().min(0),
      providersUsed: z.array(z.string().min(1)),
      rawResults: z.number().int().min(0),
      dedupedResults: z.number().int().min(0),
      paidCreditsUsed: z.number().min(0),
      startedAt: z.iso.datetime(),
      completedAt: z.iso.datetime(),
    }),
    providerBreakdown: z.array(ProviderBreakdownV2Schema),
    results: z.array(NormalizedDiscoveryResultV2Schema),
    coverage: CoverageReportV2Schema,
    warnings: z.array(z.string().min(1)),
  })
  .superRefine((value, context) => {
    if (value.summary.queriesExecuted > value.summary.queriesPlanned) {
      context.addIssue({
        code: "custom",
        path: ["summary", "queriesExecuted"],
        message: "queriesExecuted cannot exceed queriesPlanned",
      });
    }
    if (value.summary.dedupedResults !== value.results.length) {
      context.addIssue({
        code: "custom",
        path: ["summary", "dedupedResults"],
        message: "dedupedResults must equal results.length",
      });
    }
  });

export type SearchResultsArtifactV2 = z.infer<typeof SearchResultsArtifactV2Schema>;
