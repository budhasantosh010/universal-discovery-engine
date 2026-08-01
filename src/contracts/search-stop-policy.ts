import { z } from "zod";

export const SearchStopPolicyV1Schema = z.object({
  maximumQueries: z.number().int().positive(),
  maximumResults: z.number().int().positive(),
  maximumExpansionDepth: z.number().int().min(0),
  maximumRuntimeMs: z.number().int().positive().optional(),
  maximumPaidCredits: z.number().min(0).optional(),
  stopWhenNoNewResultsForRounds: z.number().int().positive().optional(),
  stopWhenDuplicateRatioAbove: z.number().min(0).max(1).optional(),
});
export type SearchStopPolicyV1 = z.infer<typeof SearchStopPolicyV1Schema>;
