import { z } from "zod";

export const HackerNewsAlgoliaHitSchema = z.looseObject({
  objectID: z.string().min(1),
  created_at: z.string().optional().nullable(),
  author: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
  url: z.string().optional().nullable(),
  story_text: z.string().optional().nullable(),
  comment_text: z.string().optional().nullable(),
  story_title: z.string().optional().nullable(),
  story_url: z.string().optional().nullable(),
  story_id: z.number().int().optional().nullable(),
  points: z.number().optional().nullable(),
  num_comments: z.number().int().optional().nullable(),
  _tags: z.array(z.string()).optional(),
});

export const HackerNewsAlgoliaResponseSchema = z.looseObject({
  hits: z.array(HackerNewsAlgoliaHitSchema),
  page: z.number().int().nonnegative().optional(),
  nbHits: z.number().int().nonnegative().optional(),
  nbPages: z.number().int().nonnegative().optional(),
  hitsPerPage: z.number().int().positive().optional(),
});

export type HackerNewsAlgoliaHit = z.infer<typeof HackerNewsAlgoliaHitSchema>;
export type HackerNewsAlgoliaResponse = z.infer<typeof HackerNewsAlgoliaResponseSchema>;
