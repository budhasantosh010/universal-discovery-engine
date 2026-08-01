import type { ZodType } from "zod";
import { extensibleStringSchema } from "./extensible.js";

export const KNOWN_SIGNAL_INTENTS = [
  "direct_purchase",
  "hiring",
  "procurement",
  "complaint",
  "recommendation_request",
  "competitor_switching",
  "manual_workaround",
  "expansion",
  "negative_evidence",
  "general_relevance",
] as const;

export type SignalIntent = (typeof KNOWN_SIGNAL_INTENTS)[number] | `custom:${string}`;
export const SignalIntentSchema = extensibleStringSchema(
  KNOWN_SIGNAL_INTENTS,
) as ZodType<SignalIntent>;
