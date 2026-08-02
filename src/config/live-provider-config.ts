import { createHash } from "node:crypto";
import { z } from "zod";

export const LIVE_PROVIDER_IDS = [
  "hacker_news_algolia",
  "hacker_news_firebase",
  "tavily_search",
  "brave_web_search",
] as const;

export type LiveProviderId = (typeof LIVE_PROVIDER_IDS)[number];
export const LiveProviderIdSchema = z.enum(LIVE_PROVIDER_IDS);
export const ProviderRuntimeModeSchema = z.enum(["fixture_only", "live_search"]);
export type ProviderRuntimeMode = z.infer<typeof ProviderRuntimeModeSchema>;
export const BroadProviderStrategySchema = z.enum(["tavily_first", "brave_first", "fanout"]);
export type BroadProviderStrategy = z.infer<typeof BroadProviderStrategySchema>;

export interface LiveProviderConfiguration {
  mode: ProviderRuntimeMode;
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
    tavilyRequests: number;
    braveRequests: number;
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
const MAX_TIMEOUT_MS = 120_000;

function value(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const configured = environment[name]?.trim();
  return configured === undefined || configured.length === 0 ? undefined : configured;
}

function positiveInteger(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  const raw = value(environment, name) ?? String(fallback);
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > maximum) {
    throw new LiveProviderConfigurationError(
      "LIVE_PROVIDER_BUDGET_INVALID",
      `${name} must be a positive integer no greater than ${String(maximum)}.`,
    );
  }
  return parsed;
}

function providerMode(raw: string): ProviderRuntimeMode {
  if (raw === "fixture_only" || raw === "live_search") return raw;
  throw new LiveProviderConfigurationError(
    "LIVE_PROVIDER_MODE_INVALID",
    "DISCOVERY_PROVIDER_MODE must be fixture_only or live_search.",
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

export function parseLiveProviderConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  modeOverride?: ProviderRuntimeMode,
): LiveProviderConfiguration {
  const mode =
    modeOverride ?? providerMode(value(environment, "DISCOVERY_PROVIDER_MODE") ?? "fixture_only");
  const providers = enabledProviders(
    value(environment, "DISCOVERY_LIVE_PROVIDERS") ?? DEFAULT_PROVIDERS,
  );
  const timeoutMs = positiveInteger(
    environment,
    "DISCOVERY_HTTP_TIMEOUT_MS",
    15_000,
    MAX_TIMEOUT_MS,
  );
  const maxAttempts = positiveInteger(environment, "DISCOVERY_HTTP_MAX_ATTEMPTS", 2, 3);
  const concurrency = positiveInteger(environment, "DISCOVERY_HTTP_CONCURRENCY", 3, 5);
  const tavilyDepth = value(environment, "DISCOVERY_TAVILY_SEARCH_DEPTH") ?? "basic";
  if (tavilyDepth !== "basic") {
    throw new LiveProviderConfigurationError(
      "LIVE_PROVIDER_BUDGET_INVALID",
      "DISCOVERY_TAVILY_SEARCH_DEPTH must be basic during C1-H.",
    );
  }

  const tavilyApiKey = value(environment, "DISCOVERY_TAVILY_API_KEY");
  const braveApiKey = value(environment, "DISCOVERY_BRAVE_API_KEY");
  if (mode === "live_search" && providers.includes("tavily_search") && tavilyApiKey === undefined) {
    throw new LiveProviderConfigurationError(
      "TAVILY_API_KEY_MISSING",
      "DISCOVERY_TAVILY_API_KEY is required when tavily_search is enabled.",
    );
  }
  if (
    mode === "live_search" &&
    providers.includes("brave_web_search") &&
    braveApiKey === undefined
  ) {
    throw new LiveProviderConfigurationError(
      "BRAVE_API_KEY_MISSING",
      "DISCOVERY_BRAVE_API_KEY is required when brave_web_search is enabled.",
    );
  }

  return {
    mode,
    enabledProviders: providers,
    http: { timeoutMs, maxAttempts, concurrency },
    budgets: {
      maximumQueriesPerRun: positiveInteger(environment, "DISCOVERY_LIVE_MAX_QUERIES", 4, 50),
      maximumResultsPerProvider: positiveInteger(
        environment,
        "DISCOVERY_MAX_RESULTS_PER_PROVIDER",
        8,
        20,
      ),
      hackerNewsAlgoliaRequests: positiveInteger(
        environment,
        "DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN",
        4,
        50,
      ),
      hackerNewsFirebaseItems: positiveInteger(
        environment,
        "DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN",
        8,
        100,
      ),
      tavilyRequests: positiveInteger(environment, "DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN", 3, 50),
      braveRequests: positiveInteger(environment, "DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN", 3, 50),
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
        enabledProviders: configuration.enabledProviders,
        http: configuration.http,
        budgets: configuration.budgets,
        tavily: { configured: configuration.tavily.apiKey !== undefined, searchDepth: "basic" },
        brave: { configured: configuration.brave.apiKey !== undefined },
        broadProviderStrategy: configuration.broadProviderStrategy,
      }),
    )
    .digest("hex");
}
