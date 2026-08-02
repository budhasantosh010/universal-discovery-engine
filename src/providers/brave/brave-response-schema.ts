import { z } from "zod";

export const BraveWebSearchResponseSchema = z.looseObject({
  web: z
    .looseObject({
      results: z.array(
        z.looseObject({
          title: z.string().min(1),
          url: z.url(),
          description: z.string().min(1),
          age: z.string().optional(),
        }),
      ),
    })
    .optional(),
});

export type BraveWebSearchResponse = z.infer<typeof BraveWebSearchResponseSchema>;
