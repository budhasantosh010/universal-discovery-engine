import type { RawSearchResultV1 } from "../../contracts/index.js";
import type { DiscoveryProvider } from "../discovery-provider.js";
import type { ProviderCapabilityV1 } from "../provider-capability.js";
import { FIXTURE_CATALOG, type FixtureCatalogRecord } from "./fixture-catalog.js";
import { matchFixtureRecords } from "./fixture-matcher.js";
import { toRawFixtureResult } from "./fixture-results.js";

export class FixtureProvider implements DiscoveryProvider {
  readonly id = "fixture_search_provider";
  readonly category = "fixture" as const;
  readonly capabilities: ProviderCapabilityV1 = {
    providerId: this.id,
    searchMethods: ["keyword_search", "structured_filter", "website_fetch", "directory_lookup"],
    sourceZones: [
      "general_web",
      "company_websites",
      "forums_communities",
      "job_boards",
      "review_sites",
      "business_directories",
      "industry_publications",
      "procurement_tenders",
      "rfp_award_databases",
      "public_records",
      "permits_licenses_inspections",
      "funding_grants_budgets",
      "research_patents_trials",
      "academic_lab_pages",
      "equipment_marketplaces",
      "maps_local",
      "news_media",
      "developer_ecosystem",
    ],
    supportsFreshnessFilter: true,
    supportsGeoFilter: true,
    supportsLanguageFilter: true,
    supportsPagination: false,
    supportsMonitoring: false,
    supportsStructuredData: true,
    estimatedCostPerRequest: 0,
    riskLevel: "low",
  };

  constructor(
    private readonly catalog: FixtureCatalogRecord[] = FIXTURE_CATALOG,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async search(input: Parameters<DiscoveryProvider["search"]>[0]): Promise<RawSearchResultV1[]> {
    if (input.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const matches = matchFixtureRecords(this.catalog, input.plan).slice(
      0,
      input.plan.maximumResults,
    );
    return Promise.resolve(
      matches.map((match) => toRawFixtureResult(match.record, input.plan, this.now())),
    );
  }
}
