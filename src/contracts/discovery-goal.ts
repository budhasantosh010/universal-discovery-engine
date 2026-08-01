import { z } from "zod";

export const DiscoveryGoalSchema = z.enum([
  "customer_opportunities",
  "procurement_discovery",
  "evidence_collection",
  "source_mapping",
  "factual_research",
  "monitoring",
]);
export type DiscoveryGoal = z.infer<typeof DiscoveryGoalSchema>;
