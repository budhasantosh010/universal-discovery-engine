import { z } from "zod";

export const SearchDepthSchema = z.enum(["shallow", "standard", "deep"]);
export type SearchDepth = z.infer<typeof SearchDepthSchema>;
