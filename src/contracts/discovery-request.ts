import { z } from "zod";
import { AnswerRequirementSchema } from "./answer-requirement.js";
import { DiscoveryGoalSchema } from "./discovery-goal.js";
import { DiscoveryModeSchema } from "./discovery-mode.js";
import { ProviderPreferenceSchema } from "./provider-preference.js";
import { RetrievalObjectiveSchema } from "./retrieval-objective.js";

export const DiscoveryRequestV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    artifactKind: z.literal("discovery_request.v1"),
    requestId: z.string().min(1).optional(),
    goal: DiscoveryGoalSchema,
    description: z.string().trim().min(1),
    answerRequirement: AnswerRequirementSchema,
    retrievalObjective: RetrievalObjectiveSchema,
    subject: z.object({
      type: z.string().trim().min(1),
      name: z.string().trim().min(1).optional(),
      description: z.string().trim().min(1),
    }),
    targetEntityTypes: z.array(z.string().trim().min(1)).optional(),
    buyerHypotheses: z.array(z.string().trim().min(1)).optional(),
    geography: z
      .object({
        country: z.string().trim().min(1).optional(),
        region: z.string().trim().min(1).optional(),
        city: z.string().trim().min(1).optional(),
        road: z.string().trim().min(1).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        radiusKm: z.number().positive().max(20_000).optional(),
      })
      .optional(),
    temporal: z
      .object({
        intent: z.enum([
          "current",
          "historical",
          "change_detection",
          "timeline",
          "forecast_input",
          "monitoring",
        ]),
        startDate: z.iso.datetime().optional(),
        endDate: z.iso.datetime().optional(),
        maxAgeDays: z.number().int().positive().optional(),
      })
      .optional(),
    languages: z.array(z.string().trim().min(1)).optional(),
    exclusions: z.array(z.string().trim().min(1)).optional(),
    domainPackIds: z.array(z.string().trim().min(1)).optional(),
    discoveryMode: DiscoveryModeSchema,
    providerPreference: ProviderPreferenceSchema,
  })
  .superRefine((value, context) => {
    const start = value.temporal?.startDate;
    const end = value.temporal?.endDate;
    if (start && end && Date.parse(start) > Date.parse(end)) {
      context.addIssue({
        code: "custom",
        path: ["temporal", "endDate"],
        message: "endDate must be on or after startDate",
      });
    }
  });

export type DiscoveryRequestV1 = z.infer<typeof DiscoveryRequestV1Schema>;
