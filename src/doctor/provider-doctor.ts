import type {
  ProviderDoctorResultV1,
  ProviderHealthReportV1,
  ProviderHealthState,
} from "../contracts/index.js";
import { ProviderHealthReportV1Schema, ProviderDoctorResultV1Schema } from "../contracts/index.js";
import { parseLiveProviderConfiguration, type LiveProviderConfiguration } from "../config/index.js";
import {
  BraveWebSearchResponseSchema,
  createSearxngSearchUrl,
  HackerNewsAlgoliaResponseSchema,
  HackerNewsMaxItemSchema,
  parseDuckDuckGoHtml,
  parseStartpageHtml,
  SearxngResponseSchema,
  TavilySearchResponseSchema,
  ProviderError,
} from "../providers/index.js";
import { ProviderHttpClient, ProviderHttpError, safeErrorMessage } from "../http/index.js";

export interface ProviderDoctorArguments {
  live: boolean;
  consumeCredit: boolean;
}

export interface ProviderDoctorDependencies {
  fetchImplementation?: typeof fetch;
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
  nowIso?: () => string;
}

export function parseProviderDoctorArguments(args: string[]): ProviderDoctorArguments {
  const allowed = new Set(["--live", "--consume-credit"]);
  const unknown = args.find((argument) => !allowed.has(argument));
  if (unknown) throw new Error(`Unknown provider doctor option: ${unknown}`);
  const live = args.includes("--live");
  const consumeCredit = args.includes("--consume-credit");
  if (consumeCredit && !live) throw new Error("--consume-credit requires --live");
  return { live, consumeCredit };
}

function fixes(state: ProviderHealthState, providerId: string): string[] {
  if (state === "unconfigured") {
    return providerId === "searxng_search"
      ? ["Configure DISCOVERY_SEARXNG_URL with an existing HTTP or HTTPS SearXNG instance."]
      : ["Enable or configure the provider before running a live probe."];
  }
  if (state === "auth_missing")
    return ["Configure the provider API key in the ignored Project A .env.local file."];
  if (state === "auth_failed")
    return ["Rotate or correct the provider API key in Project A .env.local."];
  if (state === "rate_limited")
    return ["Wait for the provider rate limit to reset or reduce request budgets."];
  if (state === "timeout")
    return ["Check network reachability or increase the provider timeout within approved bounds."];
  if (state === "challenge_detected") {
    return ["Use another provider in the free ladder; do not bypass the challenge page."];
  }
  if (state === "schema_drift")
    return ["Update the provider parser or response schema using a sanitized fixture."];
  if (state === "network_blocked") return ["Check DNS, firewall, proxy, or provider availability."];
  if (state === "invalid_response")
    return ["Inspect provider diagnostics without persisting the response body."];
  return state === "healthy" ? [] : ["Review the safe provider error and configuration checks."];
}

function stateForError(error: unknown): ProviderHealthState {
  const code =
    error instanceof ProviderError || error instanceof ProviderHttpError ? error.code : "";
  if (/CHALLENGE_DETECTED/.test(code)) return "challenge_detected";
  if (/SCHEMA_DRIFT|SCHEMA_MISMATCH/.test(code)) return "schema_drift";
  if (/TIMEOUT/.test(code)) return "timeout";
  if (/RATE_LIMITED/.test(code)) return "rate_limited";
  if (/INVALID_HTML|INVALID_JSON|CONTENT_TYPE/.test(code)) return "invalid_response";
  if (/NETWORK|CONNECTION_REFUSED|HTTP_ERROR/.test(code)) return "network_blocked";
  if (error instanceof ProviderHttpError && error.details.statusCode === 401) return "auth_failed";
  if (error instanceof ProviderHttpError && error.details.statusCode === 403) return "auth_failed";
  return "unknown_failure";
}

function configuredResult(input: {
  providerId: string;
  configured: boolean;
  state?: ProviderHealthState;
  safeMessage: string;
}): ProviderDoctorResultV1 {
  const state = input.state ?? (input.configured ? "healthy" : "unconfigured");
  return ProviderDoctorResultV1Schema.parse({
    providerId: input.providerId,
    configured: input.configured,
    available: input.configured,
    healthState: state,
    checks: [{ id: "configuration", passed: input.configured, safeMessage: input.safeMessage }],
    liveProbePerformed: false,
    paidRequestConsumed: false,
    suggestedFixes: fixes(state, input.providerId),
  });
}

function configurationResults(configuration: LiveProviderConfiguration): ProviderDoctorResultV1[] {
  const enabled = new Set(configuration.enabledProviders);
  return [
    configuredResult({
      providerId: "hacker_news_algolia",
      configured: enabled.has("hacker_news_algolia"),
      safeMessage: enabled.has("hacker_news_algolia")
        ? "Provider is enabled."
        : "Provider is disabled.",
    }),
    configuredResult({
      providerId: "hacker_news_firebase",
      configured: enabled.has("hacker_news_firebase"),
      safeMessage: enabled.has("hacker_news_firebase")
        ? "Provider is enabled."
        : "Provider is disabled.",
    }),
    configuredResult({
      providerId: "searxng_search",
      configured: enabled.has("searxng_search") && configuration.searxng.baseUrl !== undefined,
      safeMessage:
        enabled.has("searxng_search") && configuration.searxng.baseUrl !== undefined
          ? "SearXNG URL is configured and valid."
          : "SearXNG URL is not configured.",
    }),
    configuredResult({
      providerId: "duckduckgo_html_search",
      configured: enabled.has("duckduckgo_html_search") && configuration.duckDuckGo.enabled,
      safeMessage:
        enabled.has("duckduckgo_html_search") && configuration.duckDuckGo.enabled
          ? "DuckDuckGo HTML search is enabled."
          : "DuckDuckGo HTML search is disabled.",
    }),
    configuredResult({
      providerId: "startpage_html_search",
      configured: enabled.has("startpage_html_search") && configuration.startpage.enabled,
      safeMessage:
        enabled.has("startpage_html_search") && configuration.startpage.enabled
          ? "Startpage HTML search is enabled."
          : "Startpage HTML search is disabled.",
    }),
    configuredResult({
      providerId: "tavily_search",
      configured: enabled.has("tavily_search") && configuration.tavily.apiKey !== undefined,
      ...(enabled.has("tavily_search") && configuration.tavily.apiKey === undefined
        ? { state: "auth_missing" as const }
        : {}),
      safeMessage:
        enabled.has("tavily_search") && configuration.tavily.apiKey !== undefined
          ? "Tavily key is present."
          : "Tavily key is absent or provider is disabled.",
    }),
    configuredResult({
      providerId: "brave_web_search",
      configured: enabled.has("brave_web_search") && configuration.brave.apiKey !== undefined,
      ...(enabled.has("brave_web_search") && configuration.brave.apiKey === undefined
        ? { state: "auth_missing" as const }
        : {}),
      safeMessage:
        enabled.has("brave_web_search") && configuration.brave.apiKey !== undefined
          ? "Brave key is present."
          : "Brave key is absent or provider is disabled.",
    }),
  ];
}

async function liveCheck(input: {
  providerId: string;
  configured: boolean;
  paid: boolean;
  operation: () => Promise<{ statusCode?: number }>;
  now: () => number;
  secrets: string[];
}): Promise<ProviderDoctorResultV1> {
  if (!input.configured) {
    return configuredResult({
      providerId: input.providerId,
      configured: false,
      safeMessage: "Provider is not configured for this probe.",
    });
  }
  const startedAt = input.now();
  try {
    const response = await input.operation();
    return ProviderDoctorResultV1Schema.parse({
      providerId: input.providerId,
      configured: true,
      available: true,
      reachable: true,
      healthState: "healthy",
      checks: [
        { id: "configuration", passed: true, safeMessage: "Configuration is valid." },
        { id: "live_probe", passed: true, safeMessage: "Live probe returned a valid response." },
      ],
      liveProbePerformed: true,
      paidRequestConsumed: input.paid,
      latencyMs: Math.max(0, input.now() - startedAt),
      ...(response.statusCode === undefined ? {} : { responseStatus: response.statusCode }),
      suggestedFixes: [],
    });
  } catch (error) {
    const healthState = stateForError(error);
    return ProviderDoctorResultV1Schema.parse({
      providerId: input.providerId,
      configured: true,
      available: false,
      reachable: false,
      healthState,
      checks: [
        { id: "configuration", passed: true, safeMessage: "Configuration is valid." },
        {
          id: "live_probe",
          passed: false,
          safeMessage: "Live probe did not return usable results.",
        },
      ],
      liveProbePerformed: true,
      paidRequestConsumed: input.paid,
      latencyMs: Math.max(0, input.now() - startedAt),
      ...(error instanceof ProviderHttpError && error.details.statusCode !== undefined
        ? { responseStatus: error.details.statusCode }
        : {}),
      safeError: safeErrorMessage(error, input.secrets),
      suggestedFixes: fixes(healthState, input.providerId),
    });
  }
}

function report(input: {
  args: ProviderDoctorArguments;
  providers: ProviderDoctorResultV1[];
  generatedAt: string;
}): ProviderHealthReportV1 {
  const healthyProviders = input.providers
    .filter((provider) => provider.healthState === "healthy")
    .map((provider) => provider.providerId);
  const degradedProviders = input.providers
    .filter((provider) =>
      ["degraded", "challenge_detected", "rate_limited", "schema_drift", "timeout"].includes(
        provider.healthState,
      ),
    )
    .map((provider) => provider.providerId);
  const unavailableProviders = input.providers
    .filter(
      (provider) =>
        !healthyProviders.includes(provider.providerId) &&
        !degradedProviders.includes(provider.providerId),
    )
    .map((provider) => provider.providerId);
  return ProviderHealthReportV1Schema.parse({
    schemaVersion: "1.0",
    artifactKind: "provider_health_report.v1",
    generatedAt: input.generatedAt,
    mode: input.args.consumeCredit
      ? "paid_live_probe"
      : input.args.live
        ? "free_live_probe"
        : "configuration_only",
    providers: input.providers,
    healthyProviders,
    degradedProviders,
    unavailableProviders,
    paidRequestsConsumed: input.providers.filter((provider) => provider.paidRequestConsumed).length,
    warnings: [
      ...(input.args.live
        ? ["Provider probes are bounded health checks and do not prove complete web coverage."]
        : ["Configuration-only doctor mode performed zero network requests."]),
    ],
  });
}

export async function runProviderDoctor(input: {
  args: ProviderDoctorArguments;
  environment: NodeJS.ProcessEnv;
  dependencies?: ProviderDoctorDependencies;
}): Promise<ProviderHealthReportV1> {
  const configuration = parseLiveProviderConfiguration(input.environment, "fixture_only");
  const configured = configurationResults(configuration);
  const generatedAt = input.dependencies?.nowIso?.() ?? new Date().toISOString();
  if (!input.args.live) return report({ args: input.args, providers: configured, generatedAt });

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
  const providers: ProviderDoctorResultV1[] = [];

  providers.push(
    await liveCheck({
      providerId: "hacker_news_algolia",
      configured: enabled.has("hacker_news_algolia"),
      paid: false,
      now,
      secrets,
      operation: async () => {
        const result = await http.requestJson({
          providerId: "hacker_news_algolia",
          url: "https://hn.algolia.com/api/v1/search?query=video&hitsPerPage=1&page=0&tags=story",
          expectedContentTypes: ["application/json"],
          schema: HackerNewsAlgoliaResponseSchema,
        });
        return { statusCode: result.statusCode };
      },
    }),
  );
  providers.push(
    await liveCheck({
      providerId: "hacker_news_firebase",
      configured: enabled.has("hacker_news_firebase"),
      paid: false,
      now,
      secrets,
      operation: async () => {
        const result = await http.requestJson({
          providerId: "hacker_news_firebase",
          url: "https://hacker-news.firebaseio.com/v0/maxitem.json",
          expectedContentTypes: ["application/json"],
          schema: HackerNewsMaxItemSchema,
        });
        return { statusCode: result.statusCode };
      },
    }),
  );
  providers.push(
    await liveCheck({
      providerId: "searxng_search",
      configured: enabled.has("searxng_search") && configuration.searxng.baseUrl !== undefined,
      paid: false,
      now,
      secrets,
      operation: async () => {
        const result = await http.requestJson({
          providerId: "searxng_search",
          url: createSearxngSearchUrl(configuration.searxng.baseUrl ?? "http://invalid", {
            id: "doctor",
            requestId: "doctor",
            subproblemId: "doctor",
            query: "video editing software",
            discoveryGoal: "Provider health check",
            searchMethod: "keyword_search",
            sourceZone: "general_web",
            signalIntent: "general_relevance",
            searchDepth: "shallow",
            providerPreference: "free_first",
            domainPackIds: ["generic-business"],
            maximumResults: 1,
            negative: false,
            stopPolicy: {
              maximumQueries: 1,
              maximumResults: 1,
              maximumExpansionDepth: 0,
            },
          }),
          timeoutMs: configuration.searxng.timeoutMs,
          maxResponseBytes: configuration.responseLimits.maximumJsonBytes,
          expectedContentTypes: ["application/json", "text/json"],
          schema: SearxngResponseSchema,
        });
        return { statusCode: result.statusCode };
      },
    }),
  );
  providers.push(
    await liveCheck({
      providerId: "duckduckgo_html_search",
      configured: enabled.has("duckduckgo_html_search") && configuration.duckDuckGo.enabled,
      paid: false,
      now,
      secrets,
      operation: async () => {
        const url = new URL("https://html.duckduckgo.com/html/");
        url.searchParams.set("q", "video editing software");
        const result = await http.requestText({
          providerId: "duckduckgo_html_search",
          url: url.toString(),
          timeoutMs: configuration.duckDuckGo.timeoutMs,
          maxResponseBytes: configuration.responseLimits.maximumHtmlBytes,
          expectedContentTypes: ["text/html", "application/xhtml+xml"],
        });
        parseDuckDuckGoHtml(result.data);
        return { statusCode: result.statusCode };
      },
    }),
  );
  providers.push(
    await liveCheck({
      providerId: "startpage_html_search",
      configured: enabled.has("startpage_html_search") && configuration.startpage.enabled,
      paid: false,
      now,
      secrets,
      operation: async () => {
        const url = new URL("https://www.startpage.com/sp/search");
        url.searchParams.set("query", "video editing software");
        const result = await http.requestText({
          providerId: "startpage_html_search",
          url: url.toString(),
          timeoutMs: configuration.startpage.timeoutMs,
          maxResponseBytes: configuration.responseLimits.maximumHtmlBytes,
          expectedContentTypes: ["text/html", "application/xhtml+xml"],
        });
        parseStartpageHtml(result.data);
        return { statusCode: result.statusCode };
      },
    }),
  );

  const paidConfiguration = configurationResults(configuration).filter((provider) =>
    ["tavily_search", "brave_web_search"].includes(provider.providerId),
  );
  if (!input.args.consumeCredit) {
    providers.push(...paidConfiguration);
  } else {
    providers.push(
      await liveCheck({
        providerId: "tavily_search",
        configured: configuration.tavily.apiKey !== undefined,
        paid: true,
        now,
        secrets,
        operation: async () => {
          const result = await http.requestJson({
            providerId: "tavily_search",
            url: "https://api.tavily.com/search",
            method: "POST",
            headers: {
              Authorization: `Bearer ${configuration.tavily.apiKey ?? ""}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              query: "video editing software",
              search_depth: "basic",
              max_results: 1,
            }),
            expectedContentTypes: ["application/json"],
            schema: TavilySearchResponseSchema,
          });
          return { statusCode: result.statusCode };
        },
      }),
    );
    providers.push(
      await liveCheck({
        providerId: "brave_web_search",
        configured: configuration.brave.apiKey !== undefined,
        paid: true,
        now,
        secrets,
        operation: async () => {
          const result = await http.requestJson({
            providerId: "brave_web_search",
            url: "https://api.search.brave.com/res/v1/web/search?q=video%20editing%20software&count=1&safesearch=moderate",
            headers: {
              "X-Subscription-Token": configuration.brave.apiKey ?? "",
              Accept: "application/json",
              "Accept-Encoding": "gzip",
            },
            expectedContentTypes: ["application/json"],
            schema: BraveWebSearchResponseSchema,
          });
          return { statusCode: result.statusCode };
        },
      }),
    );
  }
  return report({ args: input.args, providers, generatedAt });
}

export function formatProviderDoctorResults(reportValue: ProviderHealthReportV1): string {
  return reportValue.providers
    .map((provider) =>
      [
        `provider=${provider.providerId}`,
        `configured=${provider.configured ? "yes" : "no"}`,
        `health=${provider.healthState}`,
        `latency_ms=${String(provider.latencyMs ?? 0)}`,
        `safe_error=${provider.safeError ?? "none"}`,
        `suggested_fix=${provider.suggestedFixes.join(" | ") || "none"}`,
      ].join(" "),
    )
    .join("\n");
}

export function providerDoctorSucceeded(reportValue: ProviderHealthReportV1): boolean {
  return reportValue.providers.every(
    (provider) =>
      provider.healthState !== "unknown_failure" &&
      provider.healthState !== "invalid_response" &&
      provider.healthState !== "auth_failed",
  );
}
