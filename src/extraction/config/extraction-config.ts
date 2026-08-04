import { createHash } from "node:crypto";
import { z } from "zod";

export const ExtractionModeSchema = z.enum(["none", "selected_public_pages"]);
export type ExtractionMode = z.infer<typeof ExtractionModeSchema>;
export const RobotsFailurePolicySchema = z.enum(["allow_with_warning", "deny"]);
export type RobotsFailurePolicy = z.infer<typeof RobotsFailurePolicySchema>;

export interface ExtractionConfiguration {
  mode: ExtractionMode;
  maximumUrls: number;
  maximumUrlsPerQuery: number;
  maximumUrlsPerDomain: number;
  minimumPriority: number;
  timeoutMs: number;
  maximumAttempts: number;
  maximumConcurrency: number;
  maximumDomainConcurrency: number;
  minimumDomainDelayMs: number;
  maximumRedirects: number;
  maximumHtmlBytes: number;
  maximumTextCharacters: number;
  minimumUsefulCharacters: number;
  respectRobots: boolean;
  robotsFailurePolicy: RobotsFailurePolicy;
  userAgent: string;
  extractorVersion: string;
  frontierPolicyVersion: string;
}

export class ExtractionConfigurationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ExtractionConfigurationError";
  }
}

function configured(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
): string | undefined {
  const value = environment[key]?.trim();
  return value && value.length > 0 ? value : undefined;
}

function integer(input: {
  environment: Readonly<Record<string, string | undefined>>;
  key: string;
  fallback: number;
  minimum: number;
  maximum: number;
  code: string;
}): number {
  const value = Number(configured(input.environment, input.key) ?? input.fallback);
  if (!Number.isInteger(value) || value < input.minimum || value > input.maximum) {
    throw new ExtractionConfigurationError(
      input.code,
      `${input.key} must be an integer from ${String(input.minimum)} to ${String(input.maximum)}.`,
    );
  }
  return value;
}

function ratio(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: number,
): number {
  const value = Number(configured(environment, key) ?? fallback);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new ExtractionConfigurationError(
      "EXTRACTION_BUDGET_INVALID",
      `${key} must be a number from 0 to 1.`,
    );
  }
  return value;
}

function booleanValue(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: boolean,
): boolean {
  const value = configured(environment, key)?.toLowerCase();
  if (value === undefined) return fallback;
  if (["true", "1", "yes"].includes(value)) return true;
  if (["false", "0", "no"].includes(value)) return false;
  throw new ExtractionConfigurationError(
    "EXTRACTION_ROBOTS_POLICY_INVALID",
    `${key} must be true or false.`,
  );
}

function extractionMode(raw: string): ExtractionMode {
  const parsed = ExtractionModeSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new ExtractionConfigurationError(
    "EXTRACTION_MODE_INVALID",
    "DISCOVERY_EXTRACTION_MODE must be none or selected_public_pages.",
  );
}

function robotsFailurePolicy(raw: string): RobotsFailurePolicy {
  const parsed = RobotsFailurePolicySchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new ExtractionConfigurationError(
    "EXTRACTION_ROBOTS_POLICY_INVALID",
    "DISCOVERY_EXTRACTION_ROBOTS_FAILURE_POLICY must be allow_with_warning or deny.",
  );
}

export function parseExtractionConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  modeOverride?: ExtractionMode,
  maximumUrlsOverride?: number,
): ExtractionConfiguration {
  const mode =
    modeOverride ?? extractionMode(configured(environment, "DISCOVERY_EXTRACTION_MODE") ?? "none");
  const maximumUrls =
    maximumUrlsOverride ??
    integer({
      environment,
      key: "DISCOVERY_EXTRACTION_MAX_URLS",
      fallback: 8,
      minimum: 1,
      maximum: 100,
      code: "EXTRACTION_BUDGET_INVALID",
    });
  const maximumUrlsPerQuery = integer({
    environment,
    key: "DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY",
    fallback: 3,
    minimum: 1,
    maximum: 100,
    code: "EXTRACTION_BUDGET_INVALID",
  });
  const maximumUrlsPerDomain = integer({
    environment,
    key: "DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN",
    fallback: 2,
    minimum: 1,
    maximum: 100,
    code: "EXTRACTION_BUDGET_INVALID",
  });
  if (maximumUrlsPerQuery > maximumUrls || maximumUrlsPerDomain > maximumUrls) {
    throw new ExtractionConfigurationError(
      "EXTRACTION_BUDGET_INVALID",
      "Per-query and per-domain extraction limits cannot exceed the total URL limit.",
    );
  }
  const maximumConcurrency = integer({
    environment,
    key: "DISCOVERY_EXTRACTION_MAX_CONCURRENCY",
    fallback: 3,
    minimum: 1,
    maximum: 5,
    code: "EXTRACTION_CONCURRENCY_INVALID",
  });
  const maximumDomainConcurrency = integer({
    environment,
    key: "DISCOVERY_EXTRACTION_MAX_DOMAIN_CONCURRENCY",
    fallback: 1,
    minimum: 1,
    maximum: 5,
    code: "EXTRACTION_CONCURRENCY_INVALID",
  });
  if (maximumDomainConcurrency > maximumConcurrency) {
    throw new ExtractionConfigurationError(
      "EXTRACTION_CONCURRENCY_INVALID",
      "Domain concurrency cannot exceed global extraction concurrency.",
    );
  }
  const maximumTextCharacters = integer({
    environment,
    key: "DISCOVERY_EXTRACTION_MAX_TEXT_CHARACTERS",
    fallback: 50_000,
    minimum: 1_000,
    maximum: 200_000,
    code: "EXTRACTION_TEXT_LIMIT_INVALID",
  });
  const minimumUsefulCharacters = integer({
    environment,
    key: "DISCOVERY_EXTRACTION_MIN_USEFUL_CHARACTERS",
    fallback: 200,
    minimum: 1,
    maximum: 199_999,
    code: "EXTRACTION_TEXT_LIMIT_INVALID",
  });
  if (minimumUsefulCharacters >= maximumTextCharacters) {
    throw new ExtractionConfigurationError(
      "EXTRACTION_TEXT_LIMIT_INVALID",
      "Minimum useful text must be below the maximum text limit.",
    );
  }
  return {
    mode,
    maximumUrls,
    maximumUrlsPerQuery,
    maximumUrlsPerDomain,
    minimumPriority: ratio(environment, "DISCOVERY_EXTRACTION_MIN_PRIORITY", 0.45),
    timeoutMs: integer({
      environment,
      key: "DISCOVERY_EXTRACTION_TIMEOUT_MS",
      fallback: 15_000,
      minimum: 1_000,
      maximum: 60_000,
      code: "EXTRACTION_TIMEOUT_INVALID",
    }),
    maximumAttempts: integer({
      environment,
      key: "DISCOVERY_EXTRACTION_MAX_ATTEMPTS",
      fallback: 2,
      minimum: 1,
      maximum: 3,
      code: "EXTRACTION_BUDGET_INVALID",
    }),
    maximumConcurrency,
    maximumDomainConcurrency,
    minimumDomainDelayMs: integer({
      environment,
      key: "DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS",
      fallback: 500,
      minimum: 0,
      maximum: 60_000,
      code: "EXTRACTION_CONCURRENCY_INVALID",
    }),
    maximumRedirects: integer({
      environment,
      key: "DISCOVERY_EXTRACTION_MAX_REDIRECTS",
      fallback: 5,
      minimum: 0,
      maximum: 10,
      code: "EXTRACTION_REDIRECT_LIMIT_INVALID",
    }),
    maximumHtmlBytes: integer({
      environment,
      key: "DISCOVERY_EXTRACTION_MAX_HTML_BYTES",
      fallback: 3_145_728,
      minimum: 65_536,
      maximum: 10_485_760,
      code: "EXTRACTION_RESPONSE_LIMIT_INVALID",
    }),
    maximumTextCharacters,
    minimumUsefulCharacters,
    respectRobots: booleanValue(environment, "DISCOVERY_EXTRACTION_RESPECT_ROBOTS", true),
    robotsFailurePolicy: robotsFailurePolicy(
      configured(environment, "DISCOVERY_EXTRACTION_ROBOTS_FAILURE_POLICY") ?? "allow_with_warning",
    ),
    userAgent:
      configured(environment, "DISCOVERY_EXTRACTION_USER_AGENT") ?? "UniversalDiscoveryEngine/1.0",
    extractorVersion: "basic_public_html_extractor@1.0.0",
    frontierPolicyVersion: "frontier_policy@1.0.0",
  };
}

export function publicExtractionConfigurationFingerprint(
  configuration: ExtractionConfiguration,
): string {
  return createHash("sha256").update(JSON.stringify(configuration)).digest("hex");
}
