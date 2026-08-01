import { createIndustryPack } from "../pack-factory.js";

export const realEstatePack = createIndustryPack({
  id: "real-estate",
  label: "Real estate",
  vocabulary: ["property", "land", "development", "brokerage"],
  entityTypes: ["developer", "brokerage", "property_owner", "project"],
  buyers: ["Development Director", "Managing Broker", "Asset Manager"],
  users: ["Acquisitions Analyst", "Property Manager"],
  pains: ["permit delay", "land search", "vacancy"],
  triggers: ["new development", "zoning approval", "property acquisition"],
  competitors: ["broker", "property platform"],
  workarounds: ["manual parcel search", "spreadsheet pipeline"],
  exclusions: ["property sold", "project withdrawn"],
  sourceZones: [
    "public_records",
    "permits_licenses_inspections",
    "business_directories",
    "maps_local",
  ],
});
