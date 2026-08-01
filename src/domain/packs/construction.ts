import { createIndustryPack } from "../pack-factory.js";

export const constructionPack = createIndustryPack({
  id: "construction",
  label: "Construction",
  vocabulary: ["construction", "project delay", "estimating", "subcontractor"],
  entityTypes: ["contractor", "construction_company", "project"],
  buyers: ["Project Director", "Operations Manager", "Procurement Manager"],
  users: ["Estimator", "Project Manager"],
  pains: ["project delay", "change orders", "labor shortage"],
  triggers: ["new project", "tender", "hiring estimator"],
  competitors: ["construction software", "consultant"],
  workarounds: ["spreadsheet estimating", "paper forms"],
  exclusions: ["project cancelled", "contract awarded"],
  sourceZones: [
    "procurement_tenders",
    "permits_licenses_inspections",
    "job_boards",
    "industry_publications",
  ],
});
