import type { DomainPackV1 } from "../domain-pack.js";

export const documentAutomationFunctionPack: DomainPackV1 = {
  id: "document-automation-function",
  label: "Document automation",
  packType: "function",
  vocabulary: ["document automation", "workflow automation"],
  entityTypes: [],
  buyerTitles: ["Digital Transformation Lead"],
  userTitles: ["Document Operations Manager"],
  painKeywords: ["document backlog"],
  buyingTriggerKeywords: ["modernization"],
  competitorKeywords: ["legacy document system"],
  workaroundKeywords: ["manual review"],
  exclusionKeywords: [],
  preferredSourceZones: ["procurement_tenders", "public_records"],
  riskySourceZones: [],
  preferredSignalIntents: ["procurement", "manual_workaround"],
  queryTemplates: [
    {
      id: "document-automation-rfp",
      signalIntent: "procurement",
      sourceZone: "procurement_tenders",
      template: "{{subject}} document automation tender",
    },
  ],
  notes: [],
};
