import { z } from "zod";

export const HackerNewsFirebaseItemSchema = z.looseObject({
  id: z.number().int().positive(),
  deleted: z.boolean().optional(),
  dead: z.boolean().optional(),
  type: z.enum(["job", "story", "comment", "poll", "pollopt"]),
  by: z.string().optional(),
  time: z.number().int().nonnegative().optional(),
  text: z.string().optional(),
  parent: z.number().int().positive().optional(),
  title: z.string().optional(),
  url: z.string().optional(),
  score: z.number().optional(),
  descendants: z.number().int().nonnegative().optional(),
});

export const NullableHackerNewsFirebaseItemSchema = z.union([
  HackerNewsFirebaseItemSchema,
  z.null(),
]);
export const HackerNewsMaxItemSchema = z.number().int().positive();
export type HackerNewsFirebaseItem = z.infer<typeof HackerNewsFirebaseItemSchema>;
