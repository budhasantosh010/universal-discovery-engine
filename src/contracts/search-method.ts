import type { ZodType } from "zod";
import { extensibleStringSchema } from "./extensible.js";

export const KNOWN_SEARCH_METHODS = [
  "keyword_search",
  "site_search",
  "structured_filter",
  "public_api",
  "website_fetch",
  "directory_lookup",
  "manual_review",
] as const;

export type SearchMethod = (typeof KNOWN_SEARCH_METHODS)[number] | `custom:${string}`;
export const SearchMethodSchema = extensibleStringSchema(
  KNOWN_SEARCH_METHODS,
) as ZodType<SearchMethod>;
