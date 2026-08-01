import type { SearchMethod, SourceZone } from "../contracts/index.js";

export interface ProviderCapabilityV1 {
  providerId: string;
  searchMethods: SearchMethod[];
  sourceZones: SourceZone[];
  supportsFreshnessFilter: boolean;
  supportsGeoFilter: boolean;
  supportsLanguageFilter: boolean;
  supportsPagination: boolean;
  supportsMonitoring: boolean;
  supportsStructuredData: boolean;
  rateLimitPerMinute?: number;
  estimatedCostPerRequest?: number;
  riskLevel: "low" | "medium" | "high";
}
