import { z } from "zod";

export const SearxngResultSchema = z.looseObject({
  title: z.string(),
  url: z.string(),
  content: z.string().optional(),
  engine: z.string().optional(),
  engines: z.array(z.string()).optional(),
  publishedDate: z.string().optional(),
  category: z.string().optional(),
});

export const SearxngResponseSchema = z.looseObject({
  results: z.array(SearxngResultSchema),
});

export type SearxngResponse = z.infer<typeof SearxngResponseSchema>;
