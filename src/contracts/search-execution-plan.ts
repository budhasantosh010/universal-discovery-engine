import { z } from "zod";
import { ProviderPreferenceSchema } from "./provider-preference.js";
import { SearchDepthSchema } from "./search-depth.js";
import { SearchMethodSchema } from "./search-method.js";
import { SearchStopPolicyV1Schema } from "./search-stop-policy.js";
import { SignalIntentSchema } from "./signal-intent.js";
import { SourceZoneSchema } from "./source-zone.js";

export const SearchExecutionPlanV1Schema = z.object({
  id: z.string().min(1),
  requestId: z.string().min(1),
  subproblemId: z.string().min(1),
  discoveryGoal: z.string().min(1),
  query: z.string().trim().min(1),
  sourceZone: SourceZoneSchema,
  searchMethod: SearchMethodSchema,
  signalIntent: SignalIntentSchema,
  searchDepth: SearchDepthSchema,
  providerPreference: ProviderPreferenceSchema,
  domainPackIds: z.array(z.string().min(1)),
  maximumResults: z.number().int().positive(),
  stopPolicy: SearchStopPolicyV1Schema,
  geography: z
    .object({
      country: z.string().optional(),
      region: z.string().optional(),
      city: z.string().optional(),
    })
    .optional(),
  languages: z.array(z.string()).optional(),
  negative: z.boolean(),
});
export type SearchExecutionPlanV1 = z.infer<typeof SearchExecutionPlanV1Schema>;
