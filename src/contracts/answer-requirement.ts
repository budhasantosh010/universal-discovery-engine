import { z } from "zod";

export const AnswerRequirementSchema = z.object({
  outputType: z.enum([
    "ranked_entities",
    "evidence_collection",
    "exhaustive_list",
    "source_map",
    "factual_answer",
    "comparison",
    "timeline",
    "trend",
    "monitoring_feed",
  ]),
  completenessTarget: z.enum(["best_effort", "high_recall", "high_precision", "balanced"]),
  evidenceRequirement: z.enum([
    "single_source",
    "multiple_sources",
    "official_source",
    "cross_verified",
  ]),
  maximumResults: z.number().int().positive().max(1000).optional(),
});
export type AnswerRequirement = z.infer<typeof AnswerRequirementSchema>;
