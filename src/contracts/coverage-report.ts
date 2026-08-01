import { z } from "zod";
import { SourceZoneSchema } from "./source-zone.js";

export const CoverageReportV2Schema = z.object({
  searchedSourceZones: z.array(SourceZoneSchema),
  skippedSourceZones: z.array(
    z.object({ sourceZone: SourceZoneSchema, reason: z.string().min(1) }),
  ),
  providersUsed: z.array(z.string().min(1)),
  providersUnavailable: z.array(z.string().min(1)),
  manualReviewRecommended: z.array(
    z.object({
      sourceZone: SourceZoneSchema,
      reason: z.string().min(1),
      suggestedAction: z.string().min(1),
    }),
  ),
  confidenceLimitations: z.array(z.string().min(1)),
  nextBestSearches: z.array(z.string().min(1)),
});
export type CoverageReportV2 = z.infer<typeof CoverageReportV2Schema>;
