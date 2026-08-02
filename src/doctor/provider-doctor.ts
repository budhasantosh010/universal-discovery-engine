import { z } from "zod";
import { parseLiveProviderConfiguration, type LiveProviderConfiguration } from "../config/index.js";
import {
  HackerNewsAlgoliaResponseSchema,
  HackerNewsMaxItemSchema,
} from "../providers/hacker-news/index.js";
import { BraveWebSearchResponseSchema } from "../providers/brave/index.js";
import { ProviderHttpClient, safeErrorMessage } from "../http/index.js";

const TavilyUsageSchema = z.looseObject({
  key: z.record(z.string(), z.unknown()).optional(),
  account: z.record(z.string(), z.unknown()).optional(),
});

export interface ProviderDoctorArguments {
  live: boolean;
  consumeCredit: boolean;
}

export interface ProviderDoctorResult {
  provider: "hacker_news_algolia" | "hacker_news_firebase" | "tavily_search" | "brave_web_search";
  configured: boolean;
  reachable: boolean | null;
  status: string;
  latencyMs: number;
  safeError?: string;
}

export interface ProviderDoctorDependencies {
  fetchImplementation?: typeof fetch;
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
}

export function parseProviderDoctorArguments(args: string[]): ProviderDoctorArguments {
  const allowed = new Set(["--live", "--consume-credit"]);
  const unknown = args.find((argument) => !allowed.has(argument));
  if (unknown) throw new Error(`Unknown provider doctor option: ${unknown}`);
  const live = args.includes("--live");
  const consumeCredit = args.includes("--consume-credit");
  if (consumeCredit && !live) {
    throw new Error("--consume-credit requires --live");
  }
  return { live, consumeCredit };
}

function configurationResults(configuration: LiveProviderConfiguration): ProviderDoctorResult[] {
  const enabled = new Set(configuration.enabledProviders);
  return [
    {
      provider: "hacker_news_algolia",
      configured: enabled.has("hacker_news_algolia"),
      reachable: null,
      status: enabled.has("hacker_news_algolia") ? "configuration ok" : "disabled",
      latencyMs: 0,
    },
    {
      provider: "hacker_news_firebase",
      configured: enabled.has("hacker_news_firebase"),
      reachable: null,
      status: enabled.has("hacker_news_firebase") ? "configuration ok" : "disabled",
      latencyMs: 0,
    },
    {
      provider: "tavily_search",
      configured: enabled.has("tavily_search") && configuration.tavily.apiKey !== undefined,
      reachable: null,
      status:
        enabled.has("tavily_search") && configuration.tavily.apiKey !== undefined
          ? "configuration ok"
          : enabled.has("tavily_search")
            ? "DISCOVERY_TAVILY_API_KEY missing"
            : "disabled",
      latencyMs: 0,
    },
    {
      provider: "brave_web_search",
      configured: enabled.has("brave_web_search") && configuration.brave.apiKey !== undefined,
      reachable: null,
      status:
        enabled.has("brave_web_search") && configuration.brave.apiKey !== undefined
          ? "configuration ok"
          : enabled.has("brave_web_search")
            ? "DISCOVERY_BRAVE_API_KEY missing"
            : "disabled",
      latencyMs: 0,
    },
  ];
}

async function check<T>(input: {
  provider: ProviderDoctorResult["provider"];
  configured: boolean;
  operation: () => Promise<T>;
  now: () => number;
  secrets: string[];
}): Promise<ProviderDoctorResult> {
  if (!input.configured) {
    return {
      provider: input.provider,
      configured: false,
      reachable: null,
      status: "not configured",
      latencyMs: 0,
    };
  }
  const startedAt = input.now();
  try {
    await input.operation();
    return {
      provider: input.provider,
      configured: true,
      reachable: true,
      status: "ok",
      latencyMs: Math.max(0, input.now() - startedAt),
    };
  } catch (error) {
    return {
      provider: input.provider,
      configured: true,
      reachable: false,
      status: "error",
      latencyMs: Math.max(0, input.now() - startedAt),
      safeError: safeErrorMessage(error, input.secrets),
    };
  }
}

export async function runProviderDoctor(input: {
  args: ProviderDoctorArguments;
  environment: NodeJS.ProcessEnv;
  dependencies?: ProviderDoctorDependencies;
}): Promise<ProviderDoctorResult[]> {
  const baseConfiguration = parseLiveProviderConfiguration(input.environment, "fixture_only");
  if (!input.args.live) return configurationResults(baseConfiguration);

  const configuration = parseLiveProviderConfiguration(input.environment, "live_search");
  const secrets = [configuration.tavily.apiKey, configuration.brave.apiKey].filter(
    (value): value is string => Boolean(value),
  );
  const now = input.dependencies?.now ?? Date.now;
  const http = new ProviderHttpClient({
    ...configuration.http,
    ...(input.dependencies?.fetchImplementation === undefined
      ? {}
      : { fetchImplementation: input.dependencies.fetchImplementation }),
    ...(input.dependencies?.delay === undefined ? {} : { delay: input.dependencies.delay }),
    now,
  });
  const enabled = new Set(configuration.enabledProviders);

  const results: ProviderDoctorResult[] = [];
  results.push(
    await check({
      provider: "hacker_news_algolia",
      configured: enabled.has("hacker_news_algolia"),
      now,
      secrets,
      operation: () =>
        http.requestJson({
          providerId: "hacker_news_algolia",
          url: "https://hn.algolia.com/api/v1/search?query=video&hitsPerPage=1&page=0&tags=story",
          schema: HackerNewsAlgoliaResponseSchema,
        }),
    }),
  );
  results.push(
    await check({
      provider: "hacker_news_firebase",
      configured: enabled.has("hacker_news_firebase"),
      now,
      secrets,
      operation: () =>
        http.requestJson({
          providerId: "hacker_news_firebase",
          url: "https://hacker-news.firebaseio.com/v0/maxitem.json",
          schema: HackerNewsMaxItemSchema,
        }),
    }),
  );
  results.push(
    await check({
      provider: "tavily_search",
      configured: enabled.has("tavily_search") && configuration.tavily.apiKey !== undefined,
      now,
      secrets,
      operation: () =>
        http.requestJson({
          providerId: "tavily_search",
          url: "https://api.tavily.com/usage",
          headers: { Authorization: `Bearer ${configuration.tavily.apiKey ?? ""}` },
          schema: TavilyUsageSchema,
        }),
    }),
  );

  if (!input.args.consumeCredit) {
    results.push({
      provider: "brave_web_search",
      configured: enabled.has("brave_web_search") && configuration.brave.apiKey !== undefined,
      reachable: null,
      status: "live credit check skipped",
      latencyMs: 0,
    });
  } else {
    results.push(
      await check({
        provider: "brave_web_search",
        configured: enabled.has("brave_web_search") && configuration.brave.apiKey !== undefined,
        now,
        secrets,
        operation: () =>
          http.requestJson({
            providerId: "brave_web_search",
            url: "https://api.search.brave.com/res/v1/web/search?q=video&count=1&safesearch=moderate",
            headers: {
              "X-Subscription-Token": configuration.brave.apiKey ?? "",
              Accept: "application/json",
              "Accept-Encoding": "gzip",
            },
            schema: BraveWebSearchResponseSchema,
          }),
      }),
    );
  }
  return results;
}

export function formatProviderDoctorResults(results: ProviderDoctorResult[]): string {
  return results
    .map((result) =>
      [
        `provider=${result.provider}`,
        `configured=${result.configured ? "yes" : "no"}`,
        `reachable=${result.reachable === null ? "not_checked" : result.reachable ? "yes" : "no"}`,
        `status=${result.status}`,
        `latency_ms=${String(result.latencyMs)}`,
        `safe_error=${result.safeError ?? "none"}`,
      ].join(" "),
    )
    .join("\n");
}

export function providerDoctorSucceeded(
  results: ProviderDoctorResult[],
  args: ProviderDoctorArguments,
): boolean {
  return results.every((result) => {
    if (!result.configured) return false;
    if (!args.live) return true;
    if (result.provider === "brave_web_search" && !args.consumeCredit) return true;
    return result.reachable === true;
  });
}
