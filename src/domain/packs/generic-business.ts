import type { DomainPackV1 } from "../domain-pack.js";

export const genericBusinessPack: DomainPackV1 = {
  id: "generic-business",
  label: "Generic business",
  packType: "industry",
  vocabulary: ["business", "operations", "workflow", "service"],
  entityTypes: ["company", "organization", "local_business"],
  buyerTitles: ["Founder", "Operations Manager", "Procurement Manager"],
  userTitles: ["Team Lead", "Coordinator"],
  painKeywords: ["slow", "manual", "backlog", "capacity", "delay"],
  buyingTriggerKeywords: ["hiring", "seeking", "request for proposal", "recommend"],
  competitorKeywords: ["vendor", "platform", "agency"],
  workaroundKeywords: ["spreadsheet", "manual process", "outsourcing"],
  exclusionKeywords: ["closed", "cancelled", "fully staffed"],
  preferredSourceZones: [
    "general_web",
    "company_websites",
    "job_boards",
    "review_sites",
    "business_directories",
  ],
  riskySourceZones: ["private_manual_sources"],
  preferredSignalIntents: [
    "direct_purchase",
    "hiring",
    "complaint",
    "manual_workaround",
    "negative_evidence",
  ],
  queryTemplates: [
    {
      id: "generic-direct",
      signalIntent: "direct_purchase",
      sourceZone: "general_web",
      template: "{{buyer}} {{subject}} seeking vendor",
    },
    {
      id: "generic-hiring",
      signalIntent: "hiring",
      sourceZone: "job_boards",
      template: "{{buyer}} hiring {{subject}}",
    },
    {
      id: "generic-pain",
      signalIntent: "complaint",
      sourceZone: "review_sites",
      template: "{{buyer}} {{pain}} {{subject}}",
    },
    {
      id: "generic-directory",
      signalIntent: "general_relevance",
      sourceZone: "business_directories",
      template: "{{subject}} {{region}} business directory",
    },
  ],
  notes: ["Fallback pack for unknown domains."],
};
