import { z } from "zod";
import { ProviderCategorySchema } from "./provider-category.js";
import { SearchMethodSchema } from "./search-method.js";
import { SourceZoneSchema } from "./source-zone.js";

export const ProviderBreakdownV2Schema = z.object({
  providerId: z.string().min(1),
  providerCategory: ProviderCategorySchema,
  sourceZone: SourceZoneSchema,
  searchMethod: SearchMethodSchema,
  queriesExecuted: z.number().int().min(0),
  resultsReturned: z.number().int().min(0),
  errors: z.number().int().min(0),
});
export type ProviderBreakdownV2 = z.infer<typeof ProviderBreakdownV2Schema>;
