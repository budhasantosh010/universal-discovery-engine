import { createIndustryPack } from "../pack-factory.js";

export const bioSciencePack = createIndustryPack({
  id: "bio-science",
  label: "Bio and science",
  vocabulary: ["laboratory", "research", "clinical trial", "biotech"],
  entityTypes: ["research_lab", "biotech_company", "university_lab"],
  buyers: ["Lab Director", "Principal Investigator", "Research Operations"],
  users: ["Lab Operations Manager", "Researcher"],
  pains: ["sample tracking", "data fragmentation", "manual protocol"],
  triggers: ["grant award", "new trial", "lab expansion"],
  competitors: ["lab software", "legacy LIMS"],
  workarounds: ["spreadsheet tracking", "paper notebook"],
  exclusions: ["trial terminated", "lab closed"],
  sourceZones: [
    "research_patents_trials",
    "academic_lab_pages",
    "funding_grants_budgets",
    "industry_publications",
  ],
});
