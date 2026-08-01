import type { DomainPackV1 } from "../domain-pack.js";

export const technologyFunctionPack: DomainPackV1 = {
  id: "technology-function",
  label: "Technology function",
  packType: "function",
  vocabulary: ["software", "automation", "data"],
  entityTypes: ["technology_team"],
  buyerTitles: ["CTO", "IT Director"],
  userTitles: ["Systems Manager"],
  painKeywords: ["integration", "manual data"],
  buyingTriggerKeywords: ["digital transformation"],
  competitorKeywords: ["legacy system"],
  workaroundKeywords: ["spreadsheet"],
  exclusionKeywords: [],
  preferredSourceZones: ["developer_ecosystem", "company_websites"],
  riskySourceZones: [],
  preferredSignalIntents: ["manual_workaround", "direct_purchase"],
  queryTemplates: [
    {
      id: "technology-automation",
      signalIntent: "manual_workaround",
      sourceZone: "developer_ecosystem",
      template: "{{subject}} automation {{pain}}",
    },
  ],
  notes: [],
};
