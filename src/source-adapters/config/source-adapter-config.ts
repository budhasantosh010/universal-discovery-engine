import { createHash } from "node:crypto";
import { z } from "zod";

export const SourceAdapterModeSchema = z.enum(["none", "selected_sources"]);
export type SourceAdapterMode = z.infer<typeof SourceAdapterModeSchema>;
export const ExecutableSourceFamilySchema = z.enum(["hiring"]);
export type ExecutableSourceFamily = z.infer<typeof ExecutableSourceFamilySchema>;

export interface SourceAdapterConfiguration {
  mode: SourceAdapterMode;
  sourceFamilies: ExecutableSourceFamily[];
  hiring: {
    maximumTargets: number;
    maximumBoardsPerTarget: number;
    maximumJobsPerBoard: number;
    maximumTotalJobs: number;
    maximumDiscoveryQueriesPerTarget: number;
    maximumConventionalPathProbes: number;
    providerTimeoutMs: number;
    maximumConcurrency: number;
    maximumDomainConcurrency: number;
    descriptionMaximumCharacters: number;
    totalDescriptionMaximumCharacters: number;
    includePublicCompensation: boolean;
    allowAuthenticatedFree: boolean;
    minimumTargetConfidence: number;
    minimumBoardRelationshipConfidence: number;
  };
  smartRecruiters: {
    apiKey?: string;
  };
}

export class SourceAdapterConfigurationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SourceAdapterConfigurationError";
  }
}

function value(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
): string | undefined {
  const configured = environment[key]?.trim();
  return configured === undefined || configured.length === 0 ? undefined : configured;
}

function integer(input: {
  environment: Readonly<Record<string, string | undefined>>;
  key: string;
  fallback: number;
  minimum: number;
  maximum: number;
  code: string;
}): number {
  const parsed = Number(value(input.environment, input.key) ?? String(input.fallback));
  if (!Number.isInteger(parsed) || parsed < input.minimum || parsed > input.maximum) {
    throw new SourceAdapterConfigurationError(
      input.code,
      `${input.key} must be an integer from ${String(input.minimum)} to ${String(input.maximum)}.`,
    );
  }
  return parsed;
}

function booleanValue(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: boolean,
): boolean {
  const configured = value(environment, key);
  if (configured === undefined) return fallback;
  if (["true", "1", "yes"].includes(configured.toLowerCase())) return true;
  if (["false", "0", "no"].includes(configured.toLowerCase())) return false;
  throw new SourceAdapterConfigurationError(
    "SOURCE_ADAPTER_MODE_INVALID",
    `${key} must be true or false.`,
  );
}

function ratio(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: number,
): number {
  const parsed = Number(value(environment, key) ?? String(fallback));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new SourceAdapterConfigurationError(
      "HIRING_TARGET_BUDGET_INVALID",
      `${key} must be a number from 0 to 1.`,
    );
  }
  return parsed;
}

function modeValue(raw: string): SourceAdapterMode {
  const result = SourceAdapterModeSchema.safeParse(raw);
  if (result.success) return result.data;
  throw new SourceAdapterConfigurationError(
    "SOURCE_ADAPTER_MODE_INVALID",
    "DISCOVERY_SOURCE_ADAPTER_MODE must be none or selected_sources.",
  );
}

function sourceFamilies(raw: string | undefined): ExecutableSourceFamily[] {
  if (raw === undefined) return [];
  const values = [
    ...new Set(
      raw
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  for (const family of values) {
    if (!ExecutableSourceFamilySchema.safeParse(family).success) {
      throw new SourceAdapterConfigurationError(
        "SOURCE_FAMILY_INVALID",
        `Unsupported source family: ${family}.`,
      );
    }
  }
  return values as ExecutableSourceFamily[];
}

export function parseSourceAdapterConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  modeOverride?: SourceAdapterMode,
  familyOverride?: ExecutableSourceFamily[],
  maximumTargetsOverride?: number,
  maximumBoardsOverride?: number,
  maximumJobsPerBoardOverride?: number,
): SourceAdapterConfiguration {
  const mode =
    modeOverride ?? modeValue(value(environment, "DISCOVERY_SOURCE_ADAPTER_MODE") ?? "none");
  const families =
    familyOverride ?? sourceFamilies(value(environment, "DISCOVERY_SOURCE_FAMILIES"));
  if (mode === "selected_sources" && families.length === 0) {
    throw new SourceAdapterConfigurationError(
      "SOURCE_FAMILY_INVALID",
      "selected_sources requires at least one source family.",
    );
  }
  if (mode === "none" && families.length > 0) {
    throw new SourceAdapterConfigurationError(
      "SOURCE_FAMILY_INVALID",
      "Source families require DISCOVERY_SOURCE_ADAPTER_MODE=selected_sources.",
    );
  }

  const maximumTargets =
    maximumTargetsOverride ??
    integer({
      environment,
      key: "DISCOVERY_HIRING_MAX_TARGETS",
      fallback: 10,
      minimum: 1,
      maximum: 100,
      code: "HIRING_TARGET_BUDGET_INVALID",
    });
  const maximumBoardsPerTarget =
    maximumBoardsOverride ??
    integer({
      environment,
      key: "DISCOVERY_HIRING_MAX_BOARDS_PER_TARGET",
      fallback: 3,
      minimum: 1,
      maximum: 20,
      code: "HIRING_BOARD_BUDGET_INVALID",
    });
  const maximumJobsPerBoard =
    maximumJobsPerBoardOverride ??
    integer({
      environment,
      key: "DISCOVERY_HIRING_MAX_JOBS_PER_BOARD",
      fallback: 250,
      minimum: 1,
      maximum: 1_000,
      code: "HIRING_JOB_BUDGET_INVALID",
    });
  const maximumTotalJobs = integer({
    environment,
    key: "DISCOVERY_HIRING_MAX_TOTAL_JOBS",
    fallback: 2_000,
    minimum: 1,
    maximum: 10_000,
    code: "HIRING_JOB_BUDGET_INVALID",
  });
  if (maximumJobsPerBoard > maximumTotalJobs) {
    throw new SourceAdapterConfigurationError(
      "HIRING_JOB_BUDGET_INVALID",
      "Per-board job limit cannot exceed the total job limit.",
    );
  }
  const maximumConcurrency = integer({
    environment,
    key: "DISCOVERY_HIRING_MAX_CONCURRENCY",
    fallback: 4,
    minimum: 1,
    maximum: 10,
    code: "HIRING_CONCURRENCY_INVALID",
  });
  const maximumDomainConcurrency = integer({
    environment,
    key: "DISCOVERY_HIRING_MAX_DOMAIN_CONCURRENCY",
    fallback: 1,
    minimum: 1,
    maximum: 10,
    code: "HIRING_CONCURRENCY_INVALID",
  });
  if (maximumDomainConcurrency > maximumConcurrency) {
    throw new SourceAdapterConfigurationError(
      "HIRING_CONCURRENCY_INVALID",
      "Domain concurrency cannot exceed global hiring concurrency.",
    );
  }
  const descriptionMaximumCharacters = integer({
    environment,
    key: "DISCOVERY_HIRING_DESCRIPTION_MAX_CHARACTERS",
    fallback: 50_000,
    minimum: 1_000,
    maximum: 200_000,
    code: "HIRING_DESCRIPTION_LIMIT_INVALID",
  });
  const totalDescriptionMaximumCharacters = integer({
    environment,
    key: "DISCOVERY_HIRING_TOTAL_DESCRIPTION_MAX_CHARACTERS",
    fallback: 10_000_000,
    minimum: 1_000,
    maximum: 50_000_000,
    code: "HIRING_DESCRIPTION_LIMIT_INVALID",
  });
  if (totalDescriptionMaximumCharacters < descriptionMaximumCharacters) {
    throw new SourceAdapterConfigurationError(
      "HIRING_DESCRIPTION_LIMIT_INVALID",
      "Total description limit cannot be below the per-job description limit.",
    );
  }
  const smartRecruitersApiKey = value(environment, "DISCOVERY_SMARTRECRUITERS_API_KEY");

  return {
    mode,
    sourceFamilies: families,
    hiring: {
      maximumTargets,
      maximumBoardsPerTarget,
      maximumJobsPerBoard,
      maximumTotalJobs,
      maximumDiscoveryQueriesPerTarget: integer({
        environment,
        key: "DISCOVERY_HIRING_MAX_DISCOVERY_QUERIES_PER_TARGET",
        fallback: 2,
        minimum: 0,
        maximum: 5,
        code: "HIRING_QUERY_BUDGET_INVALID",
      }),
      maximumConventionalPathProbes: integer({
        environment,
        key: "DISCOVERY_HIRING_MAX_CONVENTIONAL_PATH_PROBES",
        fallback: 4,
        minimum: 0,
        maximum: 10,
        code: "HIRING_QUERY_BUDGET_INVALID",
      }),
      providerTimeoutMs: integer({
        environment,
        key: "DISCOVERY_HIRING_PROVIDER_TIMEOUT_MS",
        fallback: 15_000,
        minimum: 1_000,
        maximum: 60_000,
        code: "HIRING_TIMEOUT_INVALID",
      }),
      maximumConcurrency,
      maximumDomainConcurrency,
      descriptionMaximumCharacters,
      totalDescriptionMaximumCharacters,
      includePublicCompensation: booleanValue(
        environment,
        "DISCOVERY_HIRING_INCLUDE_PUBLIC_COMPENSATION",
        true,
      ),
      allowAuthenticatedFree: booleanValue(
        environment,
        "DISCOVERY_HIRING_ALLOW_AUTHENTICATED_FREE",
        true,
      ),
      minimumTargetConfidence: ratio(environment, "DISCOVERY_HIRING_MIN_TARGET_CONFIDENCE", 0.6),
      minimumBoardRelationshipConfidence: ratio(
        environment,
        "DISCOVERY_HIRING_MIN_BOARD_RELATIONSHIP_CONFIDENCE",
        0.6,
      ),
    },
    smartRecruiters: {
      ...(smartRecruitersApiKey === undefined ? {} : { apiKey: smartRecruitersApiKey }),
    },
  };
}

export function publicSourceAdapterConfigurationFingerprint(
  configuration: SourceAdapterConfiguration,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        mode: configuration.mode,
        sourceFamilies: configuration.sourceFamilies,
        hiring: configuration.hiring,
        smartRecruitersConfigured: configuration.smartRecruiters.apiKey !== undefined,
      }),
    )
    .digest("hex");
}
