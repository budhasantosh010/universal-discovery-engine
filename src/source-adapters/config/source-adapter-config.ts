import { createHash } from "node:crypto";
import { z } from "zod";
import {
  GitHubAccessModeSchema,
  GitHubDepthSchema,
  type GitHubAccessMode,
  type GitHubDepth,
} from "../contracts/developer.js";
import { SpecializedModeSchema, type SpecializedMode } from "../contracts/specialized.js";
import { VideoDepthSchema, type VideoDepth } from "../contracts/video.js";
export type { GitHubAccessMode, GitHubDepth } from "../contracts/developer.js";
export type { SpecializedMode } from "../contracts/specialized.js";
export type { VideoDepth } from "../contracts/video.js";

export const SourceAdapterModeSchema = z.enum(["none", "selected_sources"]);
export type SourceAdapterMode = z.infer<typeof SourceAdapterModeSchema>;
export const ExecutableSourceFamilySchema = z.enum([
  "hiring",
  "community",
  "developer",
  "video",
  "specialized",
]);
export type ExecutableSourceFamily = z.infer<typeof ExecutableSourceFamilySchema>;
export const RedditDepthSchema = z.enum(["quick", "default", "deep"]);
export type RedditDepth = z.infer<typeof RedditDepthSchema>;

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
  reddit: {
    enabled: boolean;
    depth: RedditDepth;
    maximumQueries: number;
    maximumDiscoveredSubreddits: number;
    maximumSelectedSubreddits: number;
    maximumThreads: number;
    maximumThreadsDrilledQuick: number;
    maximumThreadsDrilledDefault: number;
    maximumThreadsDrilledDeep: number;
    maximumCommentsPerThread: number;
    maximumTotalComments: number;
    rssTimeoutMs: number;
    listingTimeoutMs: number;
    commentTimeoutMs: number;
    enrichBudgetMs: number;
    maximumConcurrency: number;
    maximumDomainConcurrency: number;
    maximumRssResponseBytes: number;
    maximumHtmlResponseBytes: number;
    arcticEnabled: boolean;
    arcticTimeoutMs: number;
    arcticBatchSize: number;
    arcticMaximumBatches: number;
    arcticPaceMs: number;
    arcticCacheMaximum: number;
    relevanceFloor: number;
    contentSafetyFilter: boolean;
  };
  github: {
    enabled: boolean;
    token?: string;
    mode: GitHubAccessMode;
    apiVersion: string;
    depth: GitHubDepth;
    maximumQueries: number;
    maximumRepositoryTargets: number;
    maximumDiscoveryItems: number;
    maximumThreadDrillQuick: number;
    maximumThreadDrillDefault: number;
    maximumThreadDrillDeep: number;
    maximumCommentsPerThread: number;
    maximumTotalComments: number;
    maximumReleasesPerRepository: number;
    maximumAnonymousSearchRequests: number;
    maximumAnonymousCoreRequests: number;
    maximumAuthenticatedSearchRequests: number;
    maximumAuthenticatedCoreRequests: number;
    requestTimeoutMs: number;
    maximumResponseBytes: number;
    maximumBodyCharacters: number;
    maximumCommentCharacters: number;
    apiConcurrency: number;
    maximumRateLimitWaitMs: number;
    discussionsEnabled: boolean;
    publicOnly: boolean;
    allowGhCliToken: boolean;
  };
  youtube: {
    enabled: boolean;
    depth: VideoDepth;
    maximumQueries: number;
    searchResultsQuick: number;
    searchResultsDefault: number;
    searchResultsDeep: number;
    maximumMetadataDetails: number;
    transcriptDrillQuick: number;
    transcriptDrillDefault: number;
    transcriptDrillDeep: number;
    commentsEnabled: boolean;
    maximumCommentVideos: number;
    maximumCommentsPerVideo: number;
    maximumCommentsTotal: number;
    searchTimeoutMs: number;
    metadataTimeoutMs: number;
    transcriptTimeoutMs: number;
    commentTimeoutMs: number;
    maximumStdoutBytes: number;
    maximumStderrBytes: number;
    maximumDescriptionCharacters: number;
    maximumTranscriptCharacters: number;
    maximumTranscriptSegments: number;
    subtitleLanguages: string[];
    contentSafetyFilter: boolean;
  };
  specialized: {
    enabled: boolean;
    mode: SpecializedMode;
    dynamicDiscovery: boolean;
    maximumPacks: number;
    maximumDiscoveryQueries: number;
    maximumCandidates: number;
    maximumSelectedSources: number;
    maximumSiteQueriesPerSource: number;
    maximumPagesPerSource: number;
    maximumFeedItemsPerSource: number;
    coverageThreshold: number;
    sourceScoreThreshold: number;
    maximumTotalPages: number;
    requestTimeoutMs: number;
    maximumResponseBytes: number;
    maximumSummaryCharacters: number;
    registryPath?: string;
    arxivEnabled: boolean;
    arxivMaximumResults: number;
    arxivMaximumTotalResults: number;
    arxivRequestDelayMs: number;
    arxivPdfDrillQuick: number;
    arxivPdfDrillDefault: number;
    arxivPdfDrillDeep: number;
    techmemeEnabled: boolean;
    diggEnabled: boolean;
    maximumExternalStdoutBytes: number;
    maximumExternalStderrBytes: number;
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

function redditRatio(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: number,
): number {
  const parsed = Number(value(environment, key) ?? String(fallback));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new SourceAdapterConfigurationError(
      "REDDIT_RELEVANCE_FLOOR_INVALID",
      `${key} must be a number from 0 to 1.`,
    );
  }
  return parsed;
}

function redditDepth(raw: string | undefined): RedditDepth {
  const parsed = RedditDepthSchema.safeParse(raw ?? "default");
  if (parsed.success) return parsed.data;
  throw new SourceAdapterConfigurationError(
    "REDDIT_DEPTH_INVALID",
    "DISCOVERY_REDDIT_DEPTH must be quick, default, or deep.",
  );
}

function githubDepth(raw: string | undefined): GitHubDepth {
  const parsed = GitHubDepthSchema.safeParse(raw ?? "default");
  if (parsed.success) return parsed.data;
  throw new SourceAdapterConfigurationError(
    "GITHUB_DEPTH_INVALID",
    "DISCOVERY_GITHUB_DEPTH must be quick, default, or deep.",
  );
}

function videoDepth(raw: string | undefined): VideoDepth {
  const parsed = VideoDepthSchema.safeParse(raw ?? "default");
  if (parsed.success) return parsed.data;
  throw new SourceAdapterConfigurationError(
    "YOUTUBE_DEPTH_INVALID",
    "DISCOVERY_YOUTUBE_DEPTH must be quick, default, or deep.",
  );
}

function specializedMode(raw: string | undefined): SpecializedMode {
  const parsed = SpecializedModeSchema.safeParse(raw ?? "auto");
  if (parsed.success) return parsed.data;
  throw new SourceAdapterConfigurationError(
    "SPECIALIZED_MODE_INVALID",
    "DISCOVERY_SPECIALIZED_MODE must be auto, known_only, or dynamic_only.",
  );
}

function specializedRatio(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: number,
): number {
  const parsed = Number(value(environment, key) ?? String(fallback));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new SourceAdapterConfigurationError(
      "SPECIALIZED_SCORE_THRESHOLD_INVALID",
      `${key} must be a number from 0 to 1.`,
    );
  }
  return parsed;
}

function stringList(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: string[],
  maximumItems: number,
): string[] {
  const raw = value(environment, key);
  const values =
    raw === undefined
      ? fallback
      : [
          ...new Set(
            raw
              .split(",")
              .map((entry) => entry.trim())
              .filter(Boolean),
          ),
        ];
  if (
    values.length === 0 ||
    values.length > maximumItems ||
    values.some((entry) => entry.length > 100)
  ) {
    throw new SourceAdapterConfigurationError(
      "YOUTUBE_SUBTITLE_LANGUAGE_INVALID",
      `${key} must contain 1 to ${String(maximumItems)} comma-separated language tags.`,
    );
  }
  return values;
}

function githubMode(raw: string | undefined): GitHubAccessMode {
  const parsed = GitHubAccessModeSchema.safeParse(raw ?? "auto");
  if (parsed.success) return parsed.data;
  throw new SourceAdapterConfigurationError(
    "GITHUB_MODE_INVALID",
    "DISCOVERY_GITHUB_MODE must be auto, anonymous_only, or authenticated_if_configured.",
  );
}

function githubApiVersion(raw: string | undefined): string {
  const version = raw?.trim() || "2026-03-10";
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(version)) {
    throw new SourceAdapterConfigurationError(
      "GITHUB_API_VERSION_INVALID",
      "DISCOVERY_GITHUB_API_VERSION must use YYYY-MM-DD.",
    );
  }
  return version;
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
  const redditMaximumConcurrency = integer({
    environment,
    key: "DISCOVERY_REDDIT_MAX_CONCURRENCY",
    fallback: 4,
    minimum: 1,
    maximum: 10,
    code: "REDDIT_CONCURRENCY_INVALID",
  });
  const redditMaximumDomainConcurrency = integer({
    environment,
    key: "DISCOVERY_REDDIT_MAX_DOMAIN_CONCURRENCY",
    fallback: 2,
    minimum: 1,
    maximum: 10,
    code: "REDDIT_CONCURRENCY_INVALID",
  });
  if (redditMaximumDomainConcurrency > redditMaximumConcurrency) {
    throw new SourceAdapterConfigurationError(
      "REDDIT_CONCURRENCY_INVALID",
      "Reddit domain concurrency cannot exceed global Reddit concurrency.",
    );
  }
  const redditMaximumDiscoveredSubreddits = integer({
    environment,
    key: "DISCOVERY_REDDIT_MAX_DISCOVERED_SUBREDDITS",
    fallback: 8,
    minimum: 1,
    maximum: 50,
    code: "REDDIT_SUBREDDIT_LIMIT_REACHED",
  });
  const redditMaximumSelectedSubreddits = integer({
    environment,
    key: "DISCOVERY_REDDIT_MAX_SELECTED_SUBREDDITS",
    fallback: 5,
    minimum: 1,
    maximum: 20,
    code: "REDDIT_SUBREDDIT_LIMIT_REACHED",
  });
  if (redditMaximumSelectedSubreddits > redditMaximumDiscoveredSubreddits) {
    throw new SourceAdapterConfigurationError(
      "REDDIT_SUBREDDIT_LIMIT_REACHED",
      "Selected subreddit budget cannot exceed discovered subreddit budget.",
    );
  }
  const redditMaximumCommentsPerThread = integer({
    environment,
    key: "DISCOVERY_REDDIT_MAX_COMMENTS_PER_THREAD",
    fallback: 10,
    minimum: 1,
    maximum: 25,
    code: "REDDIT_COMMENT_LIMIT_INVALID",
  });
  const redditMaximumTotalComments = integer({
    environment,
    key: "DISCOVERY_REDDIT_MAX_TOTAL_COMMENTS",
    fallback: 80,
    minimum: 1,
    maximum: 150,
    code: "REDDIT_COMMENT_LIMIT_INVALID",
  });
  if (redditMaximumCommentsPerThread > redditMaximumTotalComments) {
    throw new SourceAdapterConfigurationError(
      "REDDIT_COMMENT_LIMIT_INVALID",
      "Per-thread Reddit comment limit cannot exceed total comment limit.",
    );
  }
  const githubMaximumCommentsPerThread = integer({
    environment,
    key: "DISCOVERY_GITHUB_MAX_COMMENTS_PER_THREAD",
    fallback: 15,
    minimum: 1,
    maximum: 20,
    code: "GITHUB_COMMENT_BUDGET_INVALID",
  });
  const githubMaximumTotalComments = integer({
    environment,
    key: "DISCOVERY_GITHUB_MAX_COMMENTS_TOTAL",
    fallback: 120,
    minimum: 1,
    maximum: 120,
    code: "GITHUB_COMMENT_BUDGET_INVALID",
  });
  if (githubMaximumCommentsPerThread > githubMaximumTotalComments) {
    throw new SourceAdapterConfigurationError(
      "GITHUB_COMMENT_BUDGET_INVALID",
      "Per-thread GitHub comment limit cannot exceed total GitHub comment limit.",
    );
  }
  const githubToken = value(environment, "DISCOVERY_GITHUB_TOKEN");
  const githubPublicOnly = booleanValue(environment, "DISCOVERY_GITHUB_PUBLIC_ONLY", true);
  if (!githubPublicOnly) {
    throw new SourceAdapterConfigurationError(
      "GITHUB_PRIVATE_RESOURCE_REJECTED",
      "C1-J.3 requires DISCOVERY_GITHUB_PUBLIC_ONLY=true.",
    );
  }
  const githubAllowGhCliToken = booleanValue(
    environment,
    "DISCOVERY_GITHUB_ALLOW_GH_CLI_TOKEN",
    false,
  );
  if (githubAllowGhCliToken) {
    throw new SourceAdapterConfigurationError(
      "GITHUB_AUTH_FORBIDDEN",
      "Automatic gh CLI token discovery is not an approved C1-J.3 credential source.",
    );
  }
  const smartRecruitersApiKey = value(environment, "DISCOVERY_SMARTRECRUITERS_API_KEY");
  const specializedRegistryPath = value(environment, "DISCOVERY_SPECIALIZED_SOURCE_REGISTRY_PATH");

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
    reddit: {
      enabled: booleanValue(environment, "DISCOVERY_REDDIT_ENABLED", true),
      depth: redditDepth(value(environment, "DISCOVERY_REDDIT_DEPTH")),
      maximumQueries: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_QUERIES",
        fallback: 4,
        minimum: 1,
        maximum: 8,
        code: "REDDIT_QUERY_LIMIT_REACHED",
      }),
      maximumDiscoveredSubreddits: redditMaximumDiscoveredSubreddits,
      maximumSelectedSubreddits: redditMaximumSelectedSubreddits,
      maximumThreads: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_THREADS",
        fallback: 50,
        minimum: 1,
        maximum: 200,
        code: "REDDIT_THREAD_LIMIT_INVALID",
      }),
      maximumThreadsDrilledQuick: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_THREADS_DRILLED_QUICK",
        fallback: 3,
        minimum: 1,
        maximum: 20,
        code: "REDDIT_THREAD_LIMIT_INVALID",
      }),
      maximumThreadsDrilledDefault: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_THREADS_DRILLED_DEFAULT",
        fallback: 5,
        minimum: 1,
        maximum: 20,
        code: "REDDIT_THREAD_LIMIT_INVALID",
      }),
      maximumThreadsDrilledDeep: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_THREADS_DRILLED_DEEP",
        fallback: 8,
        minimum: 1,
        maximum: 20,
        code: "REDDIT_THREAD_LIMIT_INVALID",
      }),
      maximumCommentsPerThread: redditMaximumCommentsPerThread,
      maximumTotalComments: redditMaximumTotalComments,
      rssTimeoutMs: integer({
        environment,
        key: "DISCOVERY_REDDIT_RSS_TIMEOUT_MS",
        fallback: 15_000,
        minimum: 1_000,
        maximum: 60_000,
        code: "REDDIT_TIMEOUT_INVALID",
      }),
      listingTimeoutMs: integer({
        environment,
        key: "DISCOVERY_REDDIT_LISTING_TIMEOUT_MS",
        fallback: 15_000,
        minimum: 1_000,
        maximum: 60_000,
        code: "REDDIT_TIMEOUT_INVALID",
      }),
      commentTimeoutMs: integer({
        environment,
        key: "DISCOVERY_REDDIT_COMMENT_TIMEOUT_MS",
        fallback: 12_000,
        minimum: 1_000,
        maximum: 60_000,
        code: "REDDIT_TIMEOUT_INVALID",
      }),
      enrichBudgetMs: integer({
        environment,
        key: "DISCOVERY_REDDIT_ENRICH_BUDGET_MS",
        fallback: 45_000,
        minimum: 1_000,
        maximum: 180_000,
        code: "REDDIT_TIMEOUT_INVALID",
      }),
      maximumConcurrency: redditMaximumConcurrency,
      maximumDomainConcurrency: redditMaximumDomainConcurrency,
      maximumRssResponseBytes: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_RSS_RESPONSE_BYTES",
        fallback: 2_097_152,
        minimum: 1_024,
        maximum: 10_485_760,
        code: "REDDIT_RESPONSE_LIMIT_INVALID",
      }),
      maximumHtmlResponseBytes: integer({
        environment,
        key: "DISCOVERY_REDDIT_MAX_HTML_RESPONSE_BYTES",
        fallback: 4_194_304,
        minimum: 1_024,
        maximum: 20_971_520,
        code: "REDDIT_RESPONSE_LIMIT_INVALID",
      }),
      arcticEnabled: booleanValue(environment, "DISCOVERY_REDDIT_ARCTIC_ENABLED", true),
      arcticTimeoutMs: integer({
        environment,
        key: "DISCOVERY_REDDIT_ARCTIC_TIMEOUT_MS",
        fallback: 15_000,
        minimum: 1_000,
        maximum: 60_000,
        code: "REDDIT_ARCTIC_LIMIT_INVALID",
      }),
      arcticBatchSize: integer({
        environment,
        key: "DISCOVERY_REDDIT_ARCTIC_BATCH_SIZE",
        fallback: 50,
        minimum: 1,
        maximum: 50,
        code: "REDDIT_ARCTIC_LIMIT_INVALID",
      }),
      arcticMaximumBatches: integer({
        environment,
        key: "DISCOVERY_REDDIT_ARCTIC_MAX_BATCHES",
        fallback: 3,
        minimum: 1,
        maximum: 3,
        code: "REDDIT_ARCTIC_LIMIT_INVALID",
      }),
      arcticPaceMs: integer({
        environment,
        key: "DISCOVERY_REDDIT_ARCTIC_PACE_MS",
        fallback: 400,
        minimum: 400,
        maximum: 5_000,
        code: "REDDIT_ARCTIC_LIMIT_INVALID",
      }),
      arcticCacheMaximum: integer({
        environment,
        key: "DISCOVERY_REDDIT_ARCTIC_CACHE_MAX",
        fallback: 4_096,
        minimum: 1,
        maximum: 4_096,
        code: "REDDIT_ARCTIC_LIMIT_INVALID",
      }),
      relevanceFloor: redditRatio(environment, "DISCOVERY_REDDIT_RELEVANCE_FLOOR", 0.2),
      contentSafetyFilter: booleanValue(
        environment,
        "DISCOVERY_REDDIT_CONTENT_SAFETY_FILTER",
        true,
      ),
    },
    github: {
      enabled: booleanValue(environment, "DISCOVERY_GITHUB_ENABLED", true),
      ...(githubToken === undefined ? {} : { token: githubToken }),
      mode: githubMode(value(environment, "DISCOVERY_GITHUB_MODE")),
      apiVersion: githubApiVersion(value(environment, "DISCOVERY_GITHUB_API_VERSION")),
      depth: githubDepth(value(environment, "DISCOVERY_GITHUB_DEPTH")),
      maximumQueries: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_QUERIES",
        fallback: 4,
        minimum: 1,
        maximum: 8,
        code: "GITHUB_QUERY_BUDGET_INVALID",
      }),
      maximumRepositoryTargets: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_REPOSITORY_TARGETS",
        fallback: 12,
        minimum: 1,
        maximum: 15,
        code: "GITHUB_REPOSITORY_BUDGET_INVALID",
      }),
      maximumDiscoveryItems: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_DISCOVERY_ITEMS",
        fallback: 50,
        minimum: 1,
        maximum: 60,
        code: "GITHUB_DISCOVERY_BUDGET_INVALID",
      }),
      maximumThreadDrillQuick: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_THREAD_DRILL_QUICK",
        fallback: 3,
        minimum: 1,
        maximum: 8,
        code: "GITHUB_DRILL_BUDGET_INVALID",
      }),
      maximumThreadDrillDefault: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_THREAD_DRILL_DEFAULT",
        fallback: 5,
        minimum: 1,
        maximum: 8,
        code: "GITHUB_DRILL_BUDGET_INVALID",
      }),
      maximumThreadDrillDeep: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_THREAD_DRILL_DEEP",
        fallback: 8,
        minimum: 1,
        maximum: 8,
        code: "GITHUB_DRILL_BUDGET_INVALID",
      }),
      maximumCommentsPerThread: githubMaximumCommentsPerThread,
      maximumTotalComments: githubMaximumTotalComments,
      maximumReleasesPerRepository: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_RELEASES_PER_REPO",
        fallback: 5,
        minimum: 1,
        maximum: 5,
        code: "GITHUB_REPOSITORY_BUDGET_INVALID",
      }),
      maximumAnonymousSearchRequests: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_ANON_SEARCH_REQUESTS",
        fallback: 6,
        minimum: 1,
        maximum: 30,
        code: "GITHUB_RATE_BUDGET_INVALID",
      }),
      maximumAnonymousCoreRequests: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_ANON_CORE_REQUESTS",
        fallback: 24,
        minimum: 1,
        maximum: 60,
        code: "GITHUB_RATE_BUDGET_INVALID",
      }),
      maximumAuthenticatedSearchRequests: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_AUTH_SEARCH_REQUESTS",
        fallback: 20,
        minimum: 1,
        maximum: 100,
        code: "GITHUB_RATE_BUDGET_INVALID",
      }),
      maximumAuthenticatedCoreRequests: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_AUTH_CORE_REQUESTS",
        fallback: 100,
        minimum: 1,
        maximum: 500,
        code: "GITHUB_RATE_BUDGET_INVALID",
      }),
      requestTimeoutMs: integer({
        environment,
        key: "DISCOVERY_GITHUB_REQUEST_TIMEOUT_MS",
        fallback: 15_000,
        minimum: 1_000,
        maximum: 60_000,
        code: "GITHUB_TIMEOUT_INVALID",
      }),
      maximumResponseBytes: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_RESPONSE_BYTES",
        fallback: 4_194_304,
        minimum: 1_024,
        maximum: 20_971_520,
        code: "GITHUB_RESPONSE_LIMIT_INVALID",
      }),
      maximumBodyCharacters: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_BODY_CHARACTERS",
        fallback: 50_000,
        minimum: 1_000,
        maximum: 50_000,
        code: "GITHUB_RESPONSE_LIMIT_INVALID",
      }),
      maximumCommentCharacters: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_COMMENT_CHARACTERS",
        fallback: 10_000,
        minimum: 500,
        maximum: 10_000,
        code: "GITHUB_RESPONSE_LIMIT_INVALID",
      }),
      apiConcurrency: integer({
        environment,
        key: "DISCOVERY_GITHUB_API_CONCURRENCY",
        fallback: 1,
        minimum: 1,
        maximum: 1,
        code: "GITHUB_RATE_BUDGET_INVALID",
      }),
      maximumRateLimitWaitMs: integer({
        environment,
        key: "DISCOVERY_GITHUB_MAX_RATE_LIMIT_WAIT_MS",
        fallback: 60_000,
        minimum: 0,
        maximum: 60_000,
        code: "GITHUB_RATE_BUDGET_INVALID",
      }),
      discussionsEnabled: booleanValue(environment, "DISCOVERY_GITHUB_DISCUSSIONS_ENABLED", false),
      publicOnly: githubPublicOnly,
      allowGhCliToken: githubAllowGhCliToken,
    },
    youtube: {
      enabled: booleanValue(environment, "DISCOVERY_YOUTUBE_ENABLED", true),
      depth: videoDepth(value(environment, "DISCOVERY_YOUTUBE_DEPTH")),
      maximumQueries: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_QUERIES",
        fallback: 4,
        minimum: 1,
        maximum: 8,
        code: "YOUTUBE_QUERY_BUDGET_INVALID",
      }),
      searchResultsQuick: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_SEARCH_RESULTS_QUICK",
        fallback: 15,
        minimum: 1,
        maximum: 100,
        code: "YOUTUBE_SEARCH_BUDGET_INVALID",
      }),
      searchResultsDefault: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_SEARCH_RESULTS_DEFAULT",
        fallback: 30,
        minimum: 1,
        maximum: 100,
        code: "YOUTUBE_SEARCH_BUDGET_INVALID",
      }),
      searchResultsDeep: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_SEARCH_RESULTS_DEEP",
        fallback: 50,
        minimum: 1,
        maximum: 100,
        code: "YOUTUBE_SEARCH_BUDGET_INVALID",
      }),
      maximumMetadataDetails: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_METADATA_DETAILS",
        fallback: 15,
        minimum: 1,
        maximum: 50,
        code: "YOUTUBE_METADATA_BUDGET_INVALID",
      }),
      transcriptDrillQuick: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_TRANSCRIPT_DRILL_QUICK",
        fallback: 3,
        minimum: 0,
        maximum: 20,
        code: "YOUTUBE_TRANSCRIPT_BUDGET_INVALID",
      }),
      transcriptDrillDefault: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_TRANSCRIPT_DRILL_DEFAULT",
        fallback: 5,
        minimum: 0,
        maximum: 20,
        code: "YOUTUBE_TRANSCRIPT_BUDGET_INVALID",
      }),
      transcriptDrillDeep: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_TRANSCRIPT_DRILL_DEEP",
        fallback: 8,
        minimum: 0,
        maximum: 20,
        code: "YOUTUBE_TRANSCRIPT_BUDGET_INVALID",
      }),
      commentsEnabled: booleanValue(environment, "DISCOVERY_YOUTUBE_COMMENTS_ENABLED", true),
      maximumCommentVideos: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_COMMENT_VIDEOS",
        fallback: 3,
        minimum: 0,
        maximum: 20,
        code: "YOUTUBE_COMMENT_BUDGET_INVALID",
      }),
      maximumCommentsPerVideo: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_COMMENTS_PER_VIDEO",
        fallback: 20,
        minimum: 0,
        maximum: 100,
        code: "YOUTUBE_COMMENT_BUDGET_INVALID",
      }),
      maximumCommentsTotal: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_COMMENTS_TOTAL",
        fallback: 60,
        minimum: 0,
        maximum: 200,
        code: "YOUTUBE_COMMENT_BUDGET_INVALID",
      }),
      searchTimeoutMs: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_SEARCH_TIMEOUT_MS",
        fallback: 90_000,
        minimum: 1_000,
        maximum: 180_000,
        code: "YOUTUBE_TIMEOUT_INVALID",
      }),
      metadataTimeoutMs: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_METADATA_TIMEOUT_MS",
        fallback: 30_000,
        minimum: 1_000,
        maximum: 120_000,
        code: "YOUTUBE_TIMEOUT_INVALID",
      }),
      transcriptTimeoutMs: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_TRANSCRIPT_TIMEOUT_MS",
        fallback: 30_000,
        minimum: 1_000,
        maximum: 120_000,
        code: "YOUTUBE_TIMEOUT_INVALID",
      }),
      commentTimeoutMs: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_COMMENT_TIMEOUT_MS",
        fallback: 45_000,
        minimum: 1_000,
        maximum: 180_000,
        code: "YOUTUBE_TIMEOUT_INVALID",
      }),
      maximumStdoutBytes: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_STDOUT_BYTES",
        fallback: 8_388_608,
        minimum: 65_536,
        maximum: 33_554_432,
        code: "YOUTUBE_OUTPUT_LIMIT_INVALID",
      }),
      maximumStderrBytes: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_STDERR_BYTES",
        fallback: 2_097_152,
        minimum: 65_536,
        maximum: 8_388_608,
        code: "YOUTUBE_OUTPUT_LIMIT_INVALID",
      }),
      maximumDescriptionCharacters: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_DESCRIPTION_CHARACTERS",
        fallback: 25_000,
        minimum: 1_000,
        maximum: 50_000,
        code: "YOUTUBE_OUTPUT_LIMIT_INVALID",
      }),
      maximumTranscriptCharacters: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_TRANSCRIPT_CHARACTERS",
        fallback: 150_000,
        minimum: 10_000,
        maximum: 300_000,
        code: "YOUTUBE_TRANSCRIPT_BUDGET_INVALID",
      }),
      maximumTranscriptSegments: integer({
        environment,
        key: "DISCOVERY_YOUTUBE_MAX_TRANSCRIPT_SEGMENTS",
        fallback: 5_000,
        minimum: 100,
        maximum: 10_000,
        code: "YOUTUBE_TRANSCRIPT_BUDGET_INVALID",
      }),
      subtitleLanguages: stringList(
        environment,
        "DISCOVERY_YOUTUBE_SUBTITLE_LANGUAGES",
        ["en"],
        10,
      ),
      contentSafetyFilter: booleanValue(
        environment,
        "DISCOVERY_YOUTUBE_CONTENT_SAFETY_FILTER",
        true,
      ),
    },
    specialized: {
      enabled: booleanValue(environment, "DISCOVERY_SPECIALIZED_ENABLED", true),
      mode: specializedMode(value(environment, "DISCOVERY_SPECIALIZED_MODE")),
      dynamicDiscovery: booleanValue(environment, "DISCOVERY_SPECIALIZED_DYNAMIC_DISCOVERY", true),
      maximumPacks: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_PACKS",
        fallback: 3,
        minimum: 1,
        maximum: 10,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      maximumDiscoveryQueries: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_DISCOVERY_QUERIES",
        fallback: 6,
        minimum: 0,
        maximum: 10,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      maximumCandidates: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_CANDIDATES",
        fallback: 30,
        minimum: 1,
        maximum: 100,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      maximumSelectedSources: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_SELECTED_SOURCES",
        fallback: 8,
        minimum: 1,
        maximum: 30,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      maximumSiteQueriesPerSource: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_SITE_QUERIES_PER_SOURCE",
        fallback: 2,
        minimum: 1,
        maximum: 5,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      maximumPagesPerSource: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_PAGES_PER_SOURCE",
        fallback: 3,
        minimum: 1,
        maximum: 10,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      maximumFeedItemsPerSource: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_FEED_ITEMS_PER_SOURCE",
        fallback: 20,
        minimum: 1,
        maximum: 100,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      coverageThreshold: specializedRatio(
        environment,
        "DISCOVERY_SPECIALIZED_COVERAGE_THRESHOLD",
        0.65,
      ),
      sourceScoreThreshold: specializedRatio(
        environment,
        "DISCOVERY_SPECIALIZED_SOURCE_SCORE_THRESHOLD",
        0.55,
      ),
      maximumTotalPages: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_TOTAL_PAGES",
        fallback: 20,
        minimum: 1,
        maximum: 100,
        code: "SPECIALIZED_BUDGET_INVALID",
      }),
      requestTimeoutMs: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_REQUEST_TIMEOUT_MS",
        fallback: 20_000,
        minimum: 1_000,
        maximum: 120_000,
        code: "SPECIALIZED_TIMEOUT_INVALID",
      }),
      maximumResponseBytes: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_RESPONSE_BYTES",
        fallback: 2_097_152,
        minimum: 65_536,
        maximum: 10_485_760,
        code: "SPECIALIZED_RESPONSE_LIMIT_INVALID",
      }),
      maximumSummaryCharacters: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_SUMMARY_CHARACTERS",
        fallback: 10_000,
        minimum: 1_000,
        maximum: 50_000,
        code: "SPECIALIZED_RESPONSE_LIMIT_INVALID",
      }),
      ...(specializedRegistryPath === undefined ? {} : { registryPath: specializedRegistryPath }),
      arxivEnabled: booleanValue(environment, "DISCOVERY_SPECIALIZED_ARXIV_ENABLED", true),
      arxivMaximumResults: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_ARXIV_MAX_RESULTS",
        fallback: 30,
        minimum: 1,
        maximum: 50,
        code: "SPECIALIZED_ARXIV_BUDGET_INVALID",
      }),
      arxivMaximumTotalResults: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_ARXIV_MAX_TOTAL_RESULTS",
        fallback: 100,
        minimum: 1,
        maximum: 100,
        code: "SPECIALIZED_ARXIV_BUDGET_INVALID",
      }),
      arxivRequestDelayMs: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_ARXIV_REQUEST_DELAY_MS",
        fallback: 3_000,
        minimum: 3_000,
        maximum: 30_000,
        code: "SPECIALIZED_ARXIV_PACING_INVALID",
      }),
      arxivPdfDrillQuick: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_ARXIV_PDF_DRILL_QUICK",
        fallback: 0,
        minimum: 0,
        maximum: 3,
        code: "SPECIALIZED_ARXIV_BUDGET_INVALID",
      }),
      arxivPdfDrillDefault: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_ARXIV_PDF_DRILL_DEFAULT",
        fallback: 2,
        minimum: 0,
        maximum: 3,
        code: "SPECIALIZED_ARXIV_BUDGET_INVALID",
      }),
      arxivPdfDrillDeep: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_ARXIV_PDF_DRILL_DEEP",
        fallback: 3,
        minimum: 0,
        maximum: 3,
        code: "SPECIALIZED_ARXIV_BUDGET_INVALID",
      }),
      techmemeEnabled: booleanValue(environment, "DISCOVERY_SPECIALIZED_TECHMEME_ENABLED", true),
      diggEnabled: booleanValue(environment, "DISCOVERY_SPECIALIZED_DIGG_ENABLED", true),
      maximumExternalStdoutBytes: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_EXTERNAL_STDOUT_BYTES",
        fallback: 4_194_304,
        minimum: 65_536,
        maximum: 16_777_216,
        code: "SPECIALIZED_OUTPUT_LIMIT_INVALID",
      }),
      maximumExternalStderrBytes: integer({
        environment,
        key: "DISCOVERY_SPECIALIZED_MAX_EXTERNAL_STDERR_BYTES",
        fallback: 1_048_576,
        minimum: 65_536,
        maximum: 4_194_304,
        code: "SPECIALIZED_OUTPUT_LIMIT_INVALID",
      }),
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
        reddit: configuration.reddit,
        github: {
          ...configuration.github,
          token: undefined,
          tokenConfigured: configuration.github.token !== undefined,
        },
        youtube: configuration.youtube,
        specialized: {
          ...configuration.specialized,
          registryPath: undefined,
          registryOverlayConfigured: configuration.specialized.registryPath !== undefined,
        },
        smartRecruitersConfigured: configuration.smartRecruiters.apiKey !== undefined,
      }),
    )
    .digest("hex");
}
