import { z } from "zod";

const PrioritySchema = z.number().min(0).max(1);
export const RetrievalObjectiveSchema = z.object({
  recallPriority: PrioritySchema,
  precisionPriority: PrioritySchema,
  freshnessPriority: PrioritySchema,
  authorityPriority: PrioritySchema,
  diversityPriority: PrioritySchema,
});
export type RetrievalObjective = z.infer<typeof RetrievalObjectiveSchema>;
