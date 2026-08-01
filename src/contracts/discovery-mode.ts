import { z } from "zod";

export const DiscoveryModeSchema = z.enum(["free_only", "balanced", "paid_deep"]);
export type DiscoveryMode = z.infer<typeof DiscoveryModeSchema>;
