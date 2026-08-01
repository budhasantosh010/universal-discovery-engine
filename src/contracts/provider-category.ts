import { z } from "zod";

export const ProviderCategorySchema = z.enum(["free", "paid", "manual", "fixture"]);
export type ProviderCategory = z.infer<typeof ProviderCategorySchema>;
