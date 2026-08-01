import type { DomainPackV1 } from "../domain-pack.js";

export const operationsFunctionPack: DomainPackV1 = {
  id: "operations-function",
  label: "Operations function",
  packType: "function",
  vocabulary: ["operations", "workflow", "process"],
  entityTypes: ["operations_team"],
  buyerTitles: ["Operations Director"],
  userTitles: ["Operations Manager"],
  painKeywords: ["backlog", "manual process"],
  buyingTriggerKeywords: ["capacity expansion"],
  competitorKeywords: [],
  workaroundKeywords: ["manual process"],
  exclusionKeywords: [],
  preferredSourceZones: ["company_websites", "job_boards"],
  riskySourceZones: [],
  preferredSignalIntents: ["hiring", "manual_workaround"],
  queryTemplates: [
    {
      id: "operations-backlog",
      signalIntent: "manual_workaround",
      sourceZone: "company_websites",
      template: "{{subject}} operations {{pain}}",
    },
  ],
  notes: [],
};
