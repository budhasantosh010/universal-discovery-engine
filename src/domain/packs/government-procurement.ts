import { createIndustryPack } from "../pack-factory.js";

export const governmentProcurementPack = createIndustryPack({
  id: "government-procurement",
  label: "Government procurement",
  vocabulary: ["tender", "request for proposal", "contract", "public agency"],
  entityTypes: ["government_agency", "department", "public_project"],
  buyers: ["Procurement Officer", "Contracting Officer", "Department Director"],
  users: ["Program Manager", "Digital Transformation Lead"],
  pains: ["legacy process", "document backlog", "compliance burden"],
  triggers: ["open tender", "budget allocation", "modernization"],
  competitors: ["incumbent vendor", "framework contract"],
  workarounds: ["manual review", "paper workflow"],
  exclusions: ["tender closed", "award completed"],
  sourceZones: [
    "procurement_tenders",
    "rfp_award_databases",
    "public_records",
    "funding_grants_budgets",
  ],
  signals: ["procurement", "direct_purchase", "manual_workaround", "negative_evidence"],
});
