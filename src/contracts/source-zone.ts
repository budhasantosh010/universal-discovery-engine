import type { ZodType } from "zod";
import { extensibleStringSchema } from "./extensible.js";

export const KNOWN_SOURCE_ZONES = [
  "general_web",
  "search_results",
  "company_websites",
  "forums_communities",
  "social_posts",
  "deep_comments",
  "job_boards",
  "freelance_marketplaces",
  "review_sites",
  "app_marketplaces",
  "business_directories",
  "maps_local",
  "events_associations",
  "industry_publications",
  "news_media",
  "procurement_tenders",
  "rfp_award_databases",
  "public_records",
  "permits_licenses_inspections",
  "regulatory_compliance",
  "legal_court_records",
  "funding_grants_budgets",
  "research_patents_trials",
  "academic_lab_pages",
  "standards_bodies",
  "certification_databases",
  "supply_chain_vendor",
  "equipment_marketplaces",
  "import_export_trade_data",
  "developer_ecosystem",
  "datasets_databases",
  "satellite_geospatial_sources",
  "private_manual_sources",
] as const;

export type SourceZone = (typeof KNOWN_SOURCE_ZONES)[number] | `custom:${string}`;
export const SourceZoneSchema = extensibleStringSchema(KNOWN_SOURCE_ZONES) as ZodType<SourceZone>;
