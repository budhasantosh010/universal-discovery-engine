import { createIndustryPack } from "../pack-factory.js";

export const saasGtmPack = createIndustryPack({
  id: "saas-gtm",
  label: "SaaS sales and GTM",
  vocabulary: ["sales", "pipeline", "revenue operations", "outbound"],
  entityTypes: ["saas_company", "software_company"],
  buyers: ["VP Sales", "Head of Sales", "Revenue Operations"],
  users: ["Sales Development Representative", "Account Executive"],
  pains: ["pipeline gap", "manual prospecting", "low conversion"],
  triggers: ["sales hiring", "new market", "growth target"],
  competitors: ["sales platform", "agency"],
  workarounds: ["spreadsheet prospecting", "manual research"],
  exclusions: ["sales team closed", "paused outbound"],
  sourceZones: ["company_websites", "job_boards", "forums_communities", "review_sites"],
});
