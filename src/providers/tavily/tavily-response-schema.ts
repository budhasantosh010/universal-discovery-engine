import { z } from "zod";

export const TavilySearchResponseSchema = z.looseObject({
  results: z.array(
    z.looseObject({
      title: z.string().min(1),
      url: z.url(),
      content: z.string().min(1),
      score: z.number().optional(),
    }),
  ),
  usage: z.object({ credits: z.number().nonnegative() }).optional(),
  request_id: z.string().optional(),
});

export type TavilySearchResponse = z.infer<typeof TavilySearchResponseSchema>;
