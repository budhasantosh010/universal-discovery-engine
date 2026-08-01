import { z } from "zod";

export const ProviderPreferenceSchema = z.enum([
  "free_first",
  "paid_allowed",
  "paid_only",
  "manual_only",
  "fixture_only",
]);
export type ProviderPreference = z.infer<typeof ProviderPreferenceSchema>;
