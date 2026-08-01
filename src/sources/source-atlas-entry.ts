import type { SearchMethod, SourceZone } from "../contracts/index.js";

export interface SourceAtlasEntryV1 {
  id: string;
  name: string;
  baseUrl: string;
  sourceZone: SourceZone;
  supportedDomainPackIds: string[];
  countries?: string[];
  regions?: string[];
  languages?: string[];
  accessType: "public" | "api" | "paid" | "manual" | "login_required" | "blocked";
  allowedMethods: SearchMethod[];
  providerHints: string[];
  credibility: "low" | "medium" | "high" | "official";
  riskLevel: "low" | "medium" | "high";
  freshnessExpectation: "real_time" | "daily" | "weekly" | "monthly" | "rarely_updated" | "unknown";
  notes: string[];
}
