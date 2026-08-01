import type { SearchMethod, SourceZone } from "../contracts/index.js";

export function planSearchMethod(zone: SourceZone): SearchMethod {
  if (
    ["procurement_tenders", "public_records", "research_patents_trials", "job_boards"].includes(
      zone,
    )
  ) {
    return "structured_filter";
  }
  if (zone === "business_directories") return "directory_lookup";
  if (zone === "company_websites") return "website_fetch";
  return "keyword_search";
}
