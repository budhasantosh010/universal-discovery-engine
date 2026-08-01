import { createIndustryPack } from "../pack-factory.js";

export const agriculturePack = createIndustryPack({
  id: "agriculture",
  label: "Agriculture",
  vocabulary: ["farm", "irrigation", "crop", "equipment"],
  entityTypes: ["farm", "cooperative", "agriculture_business"],
  buyers: ["Farm Owner", "Operations Manager", "Equipment Manager"],
  users: ["Farm Manager", "Irrigation Technician"],
  pains: ["water shortage", "irrigation failure", "equipment downtime"],
  triggers: ["drought", "expansion", "equipment grant"],
  competitors: ["irrigation vendor", "equipment dealer"],
  workarounds: ["manual irrigation", "temporary pump"],
  exclusions: ["farm closed", "system replaced"],
  sourceZones: [
    "industry_publications",
    "funding_grants_budgets",
    "equipment_marketplaces",
    "business_directories",
  ],
});
