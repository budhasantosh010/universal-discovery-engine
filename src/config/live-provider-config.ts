import { createHash } from "node:crypto";
import { z } from "zod";

export const LIVE_PROVIDER_IDS = [
  "hacker_news_algolia",
  "hacker_news_firebase",
  "searxng_search",
  "duckduckgo_html_search",
  "startpage_html_search",
  "tavily_search",
  "brave_web_search",
] as const;

export const FREE_SEARCH_PROVIDER_IDS = [
  "searxng_search",
  "duckduckgo_html_search",
  "startpage_html_search",
] as const;

export const PAID_PROVIDER_IDS = ["tavily_search", "brave_web_search"] as const;

export type LiveProviderId = (typeof LIVE_PROVIDER_IDS)[number];
export type FreeSearchProviderId = (typeof FREE_SEARCH_PROVIDER_IDS)[number];
export type PaidProviderId = (typeof PAID_PROVIDER_IDS)[number];
export const LiveProviderIdSchema = z.enum(LIVE_PROVIDER_IDS);
export const ProviderRuntimeModeSchema = z.enum(["fixture_only", "live_search"]);
export type ProviderRuntimeMode = z.infer<typeof ProviderRuntimeModeSchema>;
export const LiveProviderPolicySchema = z.enum(["free_only", "balanced", "paid_deep"]);
export type LiveProviderPolicy = z.infer<typeof LiveProviderPolicySchema>;
export const BroadProviderStrategySchema = z.enum(["tavily_first", "brave_first", "fanout"]);
export type BroadProviderStrategy = z.infer<typeof BroadProviderStrategySchema>;

export interface LiveProviderConfiguration {
  mode: ProviderRuntimeMode;
  policy: LiveProviderPolicy;
  enabledProviders: LiveProviderId[];
  http: {
    timeoutMs: number;
    maxAttempts: number;
    concurrency: number;
  };
  budgets: {
    maximumQueriesPerRun: number;
    maximumResultsPerProvider: number;
    hackerNewsAlgoliaRequests: number;
    hackerNewsFirebaseItems: number;
    searxngRequests: number;
    duckDuckGoRequests: number;
    startpageRequests: number;
    tavilyRequests: number;
    braveRequests: number;
  };
  searxng: {
    baseUrl?: string;
    timeoutMs: number;
    maximumRequestsPerRun: number;
  };
  duckDuckGo: {
    enabled: boolean;
    timeoutMs: number;
    maximumRequestsPerRun: number;
  };
  startpage: {
    enabled: boolean;
    timeoutMs: number;
    maximumRequestsPerRun: number;
  };
  usefulCoverage: {
    minimumAcceptedResults: number;
    minimumUniqueDomains: number;
    maximumDuplicateRatio: number;
    minimumRelevantResultRatio: number;
  };
  responseLimits: {
    maximumHtmlBytes: number;
    maximumJsonBytes: number;
  };
  tavily: {
    apiKey?: string;
    searchDepth: "basic";
  };
  brave: {
    apiKey?: string;
  };
  broadProviderStrategy: BroadProviderStrategy;
}

export class LiveProviderConfigurationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "LiveProviderConfigurationError";
  }
}

const DEFAULT_PROVIDERS = LIVE_PROVIDER_IDS.join(",");
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 60_000;
const MIN_RESPONSE_BYTES = 65_536;
const MAX_RESPONSE_BYTES = 10_485_760;

function value(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const configured = environment[name]?.trim();
  return configured === undefined || configured.length === 0 ? undefined : configured;
}

function integerInRange(input: {
  environment: Readonly<Record<string, string | undefined>>;
  name: string;
  fallback: number;
  minimum: number;
  maximum: number;
  code: string;
}): number {
  const raw = value(input.environment, input.name) ?? String(input.fallback);
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < input.minimum || parsed > input.maximum) {
    throw new LiveProviderConfigurationError(
      input.code,
      `${input.name} must be an integer from ${String(input.minimum)} to ${String(input.maximum)}.`,
    );
  }
  return parsed;
}

function ratio(input: {
  environment: Readonly<Record<string, string | undefined>>;
  name: string;
  fallback: number;
}): number {
  const raw = value(input.environment, input.name) ?? String(input.fallback);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new LiveProviderConfigurationError(
      "FREE_SEARCH_COVERAGE_THRESHOLD_INVALID",
      `${input.name} must be a number from 0 to 1.`,
    );
  }
  return parsed;
}

function booleanValue(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: boolean,
): boolean {
  const raw = value(environment, name);
  if (raw === undefined) return fallback;
  if (["true", "1", "yes"].includes(raw.toLowerCase())) return true;
  if (["false", "0", "no"].includes(raw.toLowerCase())) return false;
  throw new LiveProviderConfigurationError(
    "FREE_SEARCH_CONFIGURATION_INVALID",
    `${name} must be true or false.`,
  );
}

function providerMode(raw: string): ProviderRuntimeMode {
  if (raw === "fixture_only" || raw === "live_search") return raw;
  throw new LiveProviderConfigurationError(
    "LIVE_PROVIDER_MODE_INVALID",
    "DISCOVERY_PROVIDER_MODE must be fixture_only or live_search.",
  );
}

function providerPolicy(raw: string): LiveProviderPolicy {
  const parsed = LiveProviderPolicySchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new LiveProviderConfigurationError(
    "LIVE_PROVIDER_POLICY_INVALID",
    "DISCOVERY_LIVE_PROVIDER_POLICY must be free_only, balanced, or paid_deep.",
  );
}

function broadStrategy(raw: string): BroadProviderStrategy {
  if (raw === "tavily_first" || raw === "brave_first" || raw === "fanout") return raw;
  throw new LiveProviderConfigurationError(
    "LIVE_PROVIDER_STRATEGY_INVALID",
    "DISCOVERY_BROAD_PROVIDER_STRATEGY must be tavily_first, brave_first, or fanout.",
  );
}

function enabledProviders(raw: string): LiveProviderId[] {
  const configured = [
    ...new Set(
      raw
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  for (const provider of configured) {
    if (!LIVE_PROVIDER_IDS.includes(provider as LiveProviderId)) {
      throw new LiveProviderConfigurationError(
        "LIVE_PROVIDER_UNKNOWN",
        `DISCOVERY_LIVE_PROVIDERS contains an unsupported provider: ${provider}.`,
      );
    }
  }
  return configured as LiveProviderId[];
}

function searxngUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  try {
    const parsed = new URL(raw);
    if (!(parsed.protocol === "http:" || parsed.protocol === "https:")) throw new Error();
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    throw new LiveProviderConfigurationError(
      "SEARXNG_URL_INVALID",
      "DISCOVERY_SEARXNG_URL must be an absolute HTTP or HTTPS URL.",
    );
  }
}

export function parseLiveProviderConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  modeOverride?: ProviderRuntimeMode,
  policyOverride?: LiveProviderPolicy,
): LiveProviderConfiguration {
  const mode =
    modeOverride ?? providerMode(value(environment, "DISCOVERY_PROVIDER_MODE") ?? "fixture_only");
  const policy =
    policyOverride ??
    providerPolicy(value(environment, "DISCOVERY_LIVE_PROVIDER_POLICY") ?? "free_only");
  const providers = enabledProviders(
    value(environment, "DISCOVERY_LIVE_PROVIDERS") ?? DEFAULT_PROVIDERS,
  );
  const timeoutMs = integerInRange({
    environment,
    name: "DISCOVERY_HTTP_TIMEOUT_MS",
    fallback: 15_000,
    minimum: MIN_TIMEOUT_MS,
    maximum: MAX_TIMEOUT_MS,
    code: "FREE_SEARCH_TIMEOUT_INVALID",
  });
  const maxAttempts = integerInRange({
    environment,
    name: "DISCOVERY_HTTP_MAX_ATTEMPTS",
    fallback: 2,
    minimum: 1,
    maximum: 2,
    code: "LIVE_PROVIDER_BUDGET_INVALID",
  });
  const concurrency = integerInRange({
    environment,
    name: "DISCOVERY_HTTP_CONCURRENCY",
    fallback: 3,
    minimum: 1,
    maximum: 5,
    code: "LIVE_PROVIDER_BUDGET_INVALID",
  });
  const tavilyDepth = value(environment, "DISCOVERY_TAVILY_SEARCH_DEPTH") ?? "basic";
  if (tavilyDepth !== "basic") {
    throw new LiveProviderConfigurationError(
      "LIVE_PROVIDER_BUDGET_INVALID",
      "DISCOVERY_TAVILY_SEARCH_DEPTH must be basic during C1-HF.",
    );
  }

  const duckDuckGoEnabled = booleanValue(environment, "DISCOVERY_DDG_ENABLED", true);
  const startpageEnabled = booleanValue(environment, "DISCOVERY_STARTPAGE_ENABLED", true);
  const configuredProviders = providers.filter((providerId) => {
    if (providerId === "duckduckgo_html_search") return duckDuckGoEnabled;
    if (providerId === "startpage_html_search") return startpageEnabled;
    return true;
  });
  const tavilyApiKey = value(environment, "DISCOVERY_TAVILY_API_KEY");
  const braveApiKey = value(environment, "DISCOVERY_BRAVE_API_KEY");
  const paidPermitted = policy !== "free_only";
  if (
    mode === "live_search" &&
    paidPermitted &&
    configuredProviders.includes("tavily_search") &&
    tavilyApiKey === undefined
  ) {
    throw new LiveProviderConfigurationError(
      "TAVILY_API_KEY_MISSING",
      "DISCOVERY_TAVILY_API_KEY is required when tavily_search is enabled by the selected policy.",
    );
  }
  if (
    mode === "live_search" &&
    paidPermitted &&
    configuredProviders.includes("brave_web_search") &&
    braveApiKey === undefined
  ) {
    throw new LiveProviderConfigurationError(
      "BRAVE_API_KEY_MISSING",
      "DISCOVERY_BRAVE_API_KEY is required when brave_web_search is enabled by the selected policy.",
    );
  }

  const searxngMaximumRequests = integerInRange({
    environment,
    name: "DISCOVERY_SEARXNG_MAX_REQUESTS_PER_RUN",
    fallback: 4,
    minimum: 1,
    maximum: 50,
    code: "FREE_SEARCH_BUDGET_INVALID",
  });
  const duckDuckGoMaximumRequests = integerInRange({
    environment,
    name: "DISCOVERY_DDG_MAX_REQUESTS_PER_RUN",
    fallback: 3,
    minimum: 1,
    maximum: 50,
    code: "FREE_SEARCH_BUDGET_INVALID",
  });
  const startpageMaximumRequests = integerInRange({
    environment,
    name: "DISCOVERY_STARTPAGE_MAX_REQUESTS_PER_RUN",
    fallback: 3,
    minimum: 1,
    maximum: 50,
    code: "FREE_SEARCH_BUDGET_INVALID",
  });

  const configuredSearxngUrl = searxngUrl(value(environment, "DISCOVERY_SEARXNG_URL"));

  return {
    mode,
    policy,
    enabledProviders: configuredProviders,
    http: { timeoutMs, maxAttempts, concurrency },
    budgets: {
      maximumQueriesPerRun: integerInRange({
        environment,
        name: "DISCOVERY_LIVE_MAX_QUERIES",
        fallback: 4,
        minimum: 1,
        maximum: 50,
        code: "LIVE_PROVIDER_BUDGET_INVALID",
      }),
      maximumResultsPerProvider: integerInRange({
        environment,
        name: "DISCOVERY_MAX_RESULTS_PER_PROVIDER",
        fallback: 8,
        minimum: 1,
        maximum: 20,
        code: "LIVE_PROVIDER_BUDGET_INVALID",
      }),
      hackerNewsAlgoliaRequests: integerInRange({
        environment,
        name: "DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN",
        fallback: 4,
        minimum: 1,
        maximum: 50,
        code: "LIVE_PROVIDER_BUDGET_INVALID",
      }),
      hackerNewsFirebaseItems: integerInRange({
        environment,
        name: "DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN",
        fallback: 8,
        minimum: 1,
        maximum: 100,
        code: "LIVE_PROVIDER_BUDGET_INVALID",
      }),
      searxngRequests: searxngMaximumRequests,
      duckDuckGoRequests: duckDuckGoMaximumRequests,
      startpageRequests: startpageMaximumRequests,
      tavilyRequests: integerInRange({
        environment,
        name: "DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN",
        fallback: 3,
        minimum: 1,
        maximum: 50,
        code: "LIVE_PROVIDER_BUDGET_INVALID",
      }),
      braveRequests: integerInRange({
        environment,
        name: "DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN",
        fallback: 3,
        minimum: 1,
        maximum: 50,
        code: "LIVE_PROVIDER_BUDGET_INVALID",
      }),
    },
    searxng: {
      ...(configuredSearxngUrl === undefined ? {} : { baseUrl: configuredSearxngUrl }),
      timeoutMs: integerInRange({
        environment,
        name: "DISCOVERY_SEARXNG_TIMEOUT_MS",
        fallback: 15_000,
        minimum: MIN_TIMEOUT_MS,
        maximum: MAX_TIMEOUT_MS,
        code: "FREE_SEARCH_TIMEOUT_INVALID",
      }),
      maximumRequestsPerRun: searxngMaximumRequests,
    },
    duckDuckGo: {
      enabled: duckDuckGoEnabled,
      timeoutMs: integerInRange({
        environment,
        name: "DISCOVERY_DDG_TIMEOUT_MS",
        fallback: 15_000,
        minimum: MIN_TIMEOUT_MS,
        maximum: MAX_TIMEOUT_MS,
        code: "FREE_SEARCH_TIMEOUT_INVALID",
      }),
      maximumRequestsPerRun: duckDuckGoMaximumRequests,
    },
    startpage: {
      enabled: startpageEnabled,
      timeoutMs: integerInRange({
        environment,
        name: "DISCOVERY_STARTPAGE_TIMEOUT_MS",
        fallback: 15_000,
        minimum: MIN_TIMEOUT_MS,
        maximum: MAX_TIMEOUT_MS,
        code: "FREE_SEARCH_TIMEOUT_INVALID",
      }),
      maximumRequestsPerRun: startpageMaximumRequests,
    },
    usefulCoverage: {
      minimumAcceptedResults: integerInRange({
        environment,
        name: "DISCOVERY_FREE_SEARCH_MIN_RESULTS",
        fallback: 5,
        minimum: 0,
        maximum: 100,
        code: "FREE_SEARCH_COVERAGE_THRESHOLD_INVALID",
      }),
      minimumUniqueDomains: integerInRange({
        environment,
        name: "DISCOVERY_FREE_SEARCH_MIN_UNIQUE_DOMAINS",
        fallback: 3,
        minimum: 0,
        maximum: 100,
        code: "FREE_SEARCH_COVERAGE_THRESHOLD_INVALID",
      }),
      maximumDuplicateRatio: ratio({
        environment,
        name: "DISCOVERY_FREE_SEARCH_MAX_DUPLICATE_RATIO",
        fallback: 0.7,
      }),
      minimumRelevantResultRatio: ratio({
        environment,
        name: "DISCOVERY_FREE_SEARCH_MIN_RELEVANT_RATIO",
        fallback: 0.4,
      }),
    },
    responseLimits: {
      maximumHtmlBytes: integerInRange({
        environment,
        name: "DISCOVERY_FREE_SEARCH_MAX_HTML_BYTES",
        fallback: 2_097_152,
        minimum: MIN_RESPONSE_BYTES,
        maximum: MAX_RESPONSE_BYTES,
        code: "FREE_SEARCH_RESPONSE_LIMIT_INVALID",
      }),
      maximumJsonBytes: integerInRange({
        environment,
        name: "DISCOVERY_FREE_SEARCH_MAX_JSON_BYTES",
        fallback: 2_097_152,
        minimum: MIN_RESPONSE_BYTES,
        maximum: MAX_RESPONSE_BYTES,
        code: "FREE_SEARCH_RESPONSE_LIMIT_INVALID",
      }),
    },
    tavily: {
      ...(tavilyApiKey === undefined ? {} : { apiKey: tavilyApiKey }),
      searchDepth: "basic",
    },
    brave: braveApiKey === undefined ? {} : { apiKey: braveApiKey },
    broadProviderStrategy: broadStrategy(
      value(environment, "DISCOVERY_BROAD_PROVIDER_STRATEGY") ?? "tavily_first",
    ),
  };
}

export function publicConfigurationFingerprint(configuration: LiveProviderConfiguration): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        mode: configuration.mode,
        policy: configuration.policy,
        enabledProviders: configuration.enabledProviders,
        http: configuration.http,
        budgets: configuration.budgets,
        searxng: {
          configured: configuration.searxng.baseUrl !== undefined,
          timeoutMs: configuration.searxng.timeoutMs,
          maximumRequestsPerRun: configuration.searxng.maximumRequestsPerRun,
        },
        duckDuckGo: configuration.duckDuckGo,
        startpage: configuration.startpage,
        usefulCoverage: configuration.usefulCoverage,
        responseLimits: configuration.responseLimits,
        tavily: { configured: configuration.tavily.apiKey !== undefined, searchDepth: "basic" },
        brave: { configured: configuration.brave.apiKey !== undefined },
        broadProviderStrategy: configuration.broadProviderStrategy,
      }),
    )
    .digest("hex");
}
