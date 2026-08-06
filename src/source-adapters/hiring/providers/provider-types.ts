import type { ExtractedContentArtifactV1 } from "../../../extraction/contracts/extracted-content-v1.js";
import type { StructuredContentArtifactV1 } from "../../../extraction/structured/contracts/structured-content-v1.js";
import type { ProviderHttpClient } from "../../../http/provider-http-client.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type {
  HiringProviderIdV1,
  JobBoardSourceV1,
  PublicCompensationV1,
} from "../../contracts/hiring.js";

export interface RawHiringLocation {
  rawText: string;
  city?: string | undefined;
  region?: string | undefined;
  country?: string | undefined;
  countryCode?: string | undefined;
  remote?: boolean | undefined;
}

export interface RawHiringJob {
  sourceProviderId: HiringProviderIdV1;
  sourceNativeId?: string | undefined;
  title: string;
  descriptionText?: string | undefined;
  department?: string | undefined;
  team?: string | undefined;
  function?: string | undefined;
  employmentType?: string | undefined;
  workplaceType: "remote" | "hybrid" | "on_site" | "unspecified";
  locations: RawHiringLocation[];
  compensation?: PublicCompensationV1 | undefined;
  publishedAt?: string | undefined;
  updatedAt?: string | undefined;
  validThrough?: string | undefined;
  jobUrl: string;
  applicationUrl?: string | undefined;
  requirementsText?: string | undefined;
  metadataText?: string | undefined;
  limitations: string[];
}

export interface HiringAdapterResult {
  providerId: HiringProviderIdV1;
  board: JobBoardSourceV1;
  rawJobs: RawHiringJob[];
  requests: number;
  pages: number;
  durationMs: number;
  outcome: "success" | "partial" | "zero_results" | "auth_missing";
  warnings: string[];
}

export interface HiringAdapterContext {
  board: JobBoardSourceV1;
  configuration: SourceAdapterConfiguration;
  client: ProviderHttpClient;
  extractedContent?: ExtractedContentArtifactV1;
  structuredContent?: StructuredContentArtifactV1;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface HiringProviderAdapter {
  readonly id: HiringProviderIdV1;
  retrieve(context: HiringAdapterContext): Promise<HiringAdapterResult>;
}
