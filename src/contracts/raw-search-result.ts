import { z } from "zod";
import { ProviderCategorySchema } from "./provider-category.js";
import { SearchMethodSchema } from "./search-method.js";
import { SignalIntentSchema } from "./signal-intent.js";
import { SourceZoneSchema } from "./source-zone.js";

export const RawSearchResultV1Schema = z.object({
  providerResultId: z.string().min(1),
  queryId: z.string().min(1),
  query: z.string().min(1),
  providerId: z.string().min(1),
  providerCategory: ProviderCategorySchema,
  discoveryGoal: z.string().min(1),
  searchMethod: SearchMethodSchema,
  sourceZone: SourceZoneSchema,
  signalIntent: SignalIntentSchema,
  title: z.string().min(1),
  snippet: z.string().min(1),
  url: z.url(),
  authorOrCompany: z.string().optional(),
  publishedAt: z.iso.datetime().optional(),
  discoveredAt: z.iso.datetime(),
  language: z.string().optional(),
  country: z.string().optional(),
  region: z.string().optional(),
  city: z.string().optional(),
  credibility: z.enum(["low", "medium", "high", "official"]).optional(),
  riskLevel: z.enum(["low", "medium", "high"]).optional(),
  domainPackIds: z.array(z.string()),
  targetEntityTypes: z.array(z.string()).optional(),
  raw: z.unknown().optional(),
});
export type RawSearchResultV1 = z.infer<typeof RawSearchResultV1Schema>;
