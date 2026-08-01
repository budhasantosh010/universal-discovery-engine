import { z } from "zod";
import { SignalIntentSchema } from "./signal-intent.js";
import { SourceZoneSchema } from "./source-zone.js";

export const SearchSubproblemV1Schema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  objective: z.string().min(1),
  signalIntent: SignalIntentSchema,
  preferredSourceZones: z.array(SourceZoneSchema).min(1),
  negative: z.boolean().default(false),
});
export type SearchSubproblemV1 = z.infer<typeof SearchSubproblemV1Schema>;
