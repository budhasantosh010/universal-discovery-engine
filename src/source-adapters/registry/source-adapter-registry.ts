import {
  SourceAdapterCapabilityV1Schema,
  type SourceAdapterCapabilityV1,
} from "../contracts/universal.js";

export const SOURCE_ADAPTER_REGISTRY_VERSION = "c1-j1.1";

const capabilities: SourceAdapterCapabilityV1[] = [
  {
    adapterId: "greenhouse_public_jobs",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "keyless_free",
    sourceZones: ["company_websites", "search_results"],
    searchMethods: ["public_job_board_api"],
    supportsTemporalFilter: false,
    supportsPagination: false,
    supportsDetailEnrichment: true,
    supportsEngagement: false,
    authentication: { required: false, configurationKeys: [] },
    limits: { maximumRequestsPerTarget: 3, maximumPagesPerTarget: 1, maximumItemsPerTarget: 1_000 },
    riskLevel: "low",
    doctorChecks: ["registration", "url_template", "response_schema", "request_limits"],
    limitations: [
      "Only public published Job Board API data is retrieved.",
      "Application endpoints are never called.",
    ],
  },
  {
    adapterId: "ashby_public_jobs",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "keyless_free",
    sourceZones: ["company_websites", "search_results"],
    searchMethods: ["public_job_board_api"],
    supportsTemporalFilter: false,
    supportsPagination: false,
    supportsDetailEnrichment: true,
    supportsEngagement: false,
    authentication: { required: false, configurationKeys: [] },
    limits: { maximumRequestsPerTarget: 3, maximumPagesPerTarget: 1, maximumItemsPerTarget: 1_000 },
    riskLevel: "low",
    doctorChecks: ["registration", "url_template", "response_schema", "request_limits"],
    limitations: [
      "Only public listed postings are retained.",
      "Authenticated Ashby APIs are not used.",
    ],
  },
  {
    adapterId: "lever_public_jobs",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "keyless_free",
    sourceZones: ["company_websites", "search_results"],
    searchMethods: ["public_job_board_api"],
    supportsTemporalFilter: false,
    supportsPagination: true,
    supportsDetailEnrichment: true,
    supportsEngagement: false,
    authentication: { required: false, configurationKeys: [] },
    limits: { maximumRequestsPerTarget: 3, maximumPagesPerTarget: 3, maximumItemsPerTarget: 1_000 },
    riskLevel: "low",
    doctorChecks: ["registration", "global_and_eu_urls", "response_schema", "request_limits"],
    limitations: [
      "Only public published Postings API records are retrieved.",
      "Application POST endpoints are never called.",
    ],
  },
  {
    adapterId: "workable_public_jobs",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "keyless_free",
    sourceZones: ["company_websites", "search_results"],
    searchMethods: ["public_job_board_api"],
    supportsTemporalFilter: false,
    supportsPagination: false,
    supportsDetailEnrichment: true,
    supportsEngagement: false,
    authentication: { required: false, configurationKeys: [] },
    limits: { maximumRequestsPerTarget: 3, maximumPagesPerTarget: 1, maximumItemsPerTarget: 1_000 },
    riskLevel: "low",
    doctorChecks: ["registration", "public_account_url", "response_schema", "request_limits"],
    limitations: [
      "Only the public account endpoint is used.",
      "Private SPI endpoints are never called.",
    ],
  },
  {
    adapterId: "smartrecruiters_posting_api",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "authenticated_free",
    sourceZones: ["company_websites", "search_results"],
    searchMethods: ["authenticated_public_posting_api"],
    supportsTemporalFilter: false,
    supportsPagination: true,
    supportsDetailEnrichment: true,
    supportsEngagement: false,
    authentication: { required: true, configurationKeys: ["DISCOVERY_SMARTRECRUITERS_API_KEY"] },
    limits: { maximumRequestsPerTarget: 6, maximumPagesPerTarget: 3, maximumItemsPerTarget: 1_000 },
    riskLevel: "medium",
    doctorChecks: ["registration", "secret_presence", "authorization_redaction", "response_schema"],
    limitations: [
      "The API is skipped when authentication is absent.",
      "Candidate and application endpoints are never called.",
    ],
  },
  {
    adapterId: "jobposting_jsonld",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "keyless_free",
    sourceZones: ["company_websites"],
    searchMethods: ["existing_structured_content"],
    supportsTemporalFilter: true,
    supportsPagination: false,
    supportsDetailEnrichment: true,
    supportsEngagement: false,
    authentication: { required: false, configurationKeys: [] },
    limits: { maximumRequestsPerTarget: 0, maximumPagesPerTarget: 0, maximumItemsPerTarget: 1_000 },
    riskLevel: "low",
    doctorChecks: ["registration", "schema_validator", "expiration_filter"],
    limitations: [
      "Only already-extracted public JSON-LD is interpreted.",
      "Missing fields are not inferred.",
    ],
  },
  {
    adapterId: "generic_careers_page",
    adapterVersion: "1.0.0",
    sourceFamily: "hiring",
    accessCategory: "keyless_free",
    sourceZones: ["company_websites"],
    searchMethods: ["existing_structured_content", "bounded_public_page"],
    supportsTemporalFilter: false,
    supportsPagination: false,
    supportsDetailEnrichment: false,
    supportsEngagement: false,
    authentication: { required: false, configurationKeys: [] },
    limits: { maximumRequestsPerTarget: 4, maximumPagesPerTarget: 4, maximumItemsPerTarget: 500 },
    riskLevel: "medium",
    doctorChecks: ["registration", "two_signal_rule", "schema_validator", "request_limits"],
    limitations: [
      "Generic parsing is conservative and may omit dates, compensation, departments, or remote status.",
    ],
  },
];

export const SOURCE_ADAPTER_CAPABILITIES = capabilities.map((capability) =>
  SourceAdapterCapabilityV1Schema.parse(capability),
);

export class SourceAdapterRegistry {
  readonly #capabilities = new Map(
    SOURCE_ADAPTER_CAPABILITIES.map((capability) => [capability.adapterId, capability]),
  );

  get(adapterId: string): SourceAdapterCapabilityV1 | undefined {
    return this.#capabilities.get(adapterId);
  }

  list(): SourceAdapterCapabilityV1[] {
    return [...this.#capabilities.values()];
  }

  listByFamily(
    sourceFamily: SourceAdapterCapabilityV1["sourceFamily"],
  ): SourceAdapterCapabilityV1[] {
    return this.list().filter((capability) => capability.sourceFamily === sourceFamily);
  }
}
