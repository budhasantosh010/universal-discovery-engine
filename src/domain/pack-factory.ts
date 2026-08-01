import type { DomainPackV1 } from "./domain-pack.js";

export function createIndustryPack(input: {
  id: string;
  label: string;
  vocabulary: string[];
  entityTypes: string[];
  buyers: string[];
  users: string[];
  pains: string[];
  triggers: string[];
  competitors: string[];
  workarounds: string[];
  exclusions: string[];
  sourceZones: DomainPackV1["preferredSourceZones"];
  signals?: DomainPackV1["preferredSignalIntents"];
  notes?: string[];
}): DomainPackV1 {
  return {
    id: input.id,
    label: input.label,
    packType: "industry",
    vocabulary: input.vocabulary,
    entityTypes: input.entityTypes,
    buyerTitles: input.buyers,
    userTitles: input.users,
    painKeywords: input.pains,
    buyingTriggerKeywords: input.triggers,
    competitorKeywords: input.competitors,
    workaroundKeywords: input.workarounds,
    exclusionKeywords: input.exclusions,
    preferredSourceZones: [...new Set([...input.sourceZones, "company_websites" as const])],
    riskySourceZones: ["private_manual_sources"],
    preferredSignalIntents: input.signals ?? [
      "direct_purchase",
      "hiring",
      "complaint",
      "manual_workaround",
      "negative_evidence",
    ],
    queryTemplates: [
      {
        id: `${input.id}-direct`,
        signalIntent: "direct_purchase",
        sourceZone: input.sourceZones[0] ?? "general_web",
        template: "{{buyer}} {{subject}} {{signal}}",
      },
      {
        id: `${input.id}-hiring`,
        signalIntent: "hiring",
        sourceZone: "job_boards",
        template: "{{buyer}} hiring {{subject}}",
      },
      {
        id: `${input.id}-pain`,
        signalIntent: "complaint",
        sourceZone: "forums_communities",
        template: "{{buyer}} {{pain}} {{subject}}",
      },
      {
        id: `${input.id}-workaround`,
        signalIntent: "manual_workaround",
        sourceZone: "review_sites",
        template: "{{buyer}} {{workaround}} {{subject}}",
      },
      {
        id: `${input.id}-directory`,
        signalIntent: "general_relevance",
        sourceZone: "business_directories",
        template: "{{subject}} {{region}} business directory",
      },
      {
        id: `${input.id}-publication`,
        signalIntent: "general_relevance",
        sourceZone: "industry_publications",
        template: "{{subject}} {{signal}} industry publication",
      },
    ],
    notes: input.notes ?? [],
  };
}
