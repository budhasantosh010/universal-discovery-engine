import type { DomainPackV1 } from "../domain-pack.js";

export const newJerseyGeographyPack: DomainPackV1 = {
  id: "new-jersey-geography",
  label: "New Jersey",
  packType: "geography",
  vocabulary: ["New Jersey", "NJ"],
  entityTypes: [],
  buyerTitles: [],
  userTitles: [],
  painKeywords: [],
  buyingTriggerKeywords: [],
  competitorKeywords: [],
  workaroundKeywords: [],
  exclusionKeywords: [],
  preferredSourceZones: ["public_records", "permits_licenses_inspections", "maps_local"],
  riskySourceZones: [],
  preferredSignalIntents: ["general_relevance"],
  queryTemplates: [
    {
      id: "nj-public-records",
      signalIntent: "general_relevance",
      sourceZone: "public_records",
      template: "{{subject}} New Jersey public records",
    },
  ],
  notes: ["Geography pack for deterministic composition tests."],
};
