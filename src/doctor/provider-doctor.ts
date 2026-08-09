import { z } from "zod";
import type {
  ProviderDoctorResultV1,
  ProviderHealthReportV1,
  ProviderHealthState,
} from "../contracts/index.js";
import {
  DiscoveryRequestV1Schema,
  ProviderHealthReportV1Schema,
  ProviderDoctorResultV1Schema,
} from "../contracts/index.js";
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
import {
  ArxivPublicApiAdapter,
  AshbyPublicJobsAdapter,
  buildRedditRssUrl,
  buildSpecializedSourceContext,
  CommunityQueryV1Schema,
  createCommunityHttpClients,
  fetchArcticBackfill,
  fetchRedditRss,
  fetchShredditComments,
  fetchShredditListing,
  deterministicJobBoardId,
  DiggAiCliAdapter,
  GreenhousePublicJobsAdapter,
  GitHubApiClient,
  GitHubDeveloperError,
  LeverPublicJobsAdapter,
  parseSourceAdapterConfiguration,
  redditPostRef,
  SmartRecruitersPostingApiAdapter,
  SourceAdapterRegistry,
  SubredditTargetV1Schema,
  WorkablePublicJobsAdapter,
  YtDlpClient,
  YouTubeAdapterError,
  safeYouTubeFailure,
  type HiringProviderAdapter,
  type HiringProviderIdV1,
  type JobBoardSourceV1,
} from "../source-adapters/index.js";

export interface ProviderDoctorArguments {
  live: boolean;
  consumeCredit: boolean;
  hiringTargetsPath?: string;
  redditThreadUrl?: string;
}

export interface HiringDoctorTarget {
  providerId: HiringProviderIdV1;
  boardSlug: string;
  publicBoardUrl: string;
  companyName: string;
  companyDomain?: string | undefined;
  providerRegion?: string | undefined;
}

const HiringDoctorTargetSchema = z
  .object({
    providerId: z.enum([
      "greenhouse_public_jobs",
      "ashby_public_jobs",
      "lever_public_jobs",
      "workable_public_jobs",
      "smartrecruiters_posting_api",
    ]),
    boardSlug: z.string().min(1).max(200),
    publicBoardUrl: z.url(),
    companyName: z.string().min(1).max(500),
    companyDomain: z.string().min(1).max(253).optional(),
    providerRegion: z.string().min(1).max(100).optional(),
  })
  .strict();

export function parseHiringDoctorTargets(value: unknown): HiringDoctorTarget[] {
  return z.array(HiringDoctorTargetSchema).max(50).parse(value);
}

export interface ProviderDoctorDependencies {
  fetchImplementation?: typeof fetch;
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
  nowIso?: () => string;
  hiringTargets?: HiringDoctorTarget[];
}

export function parseProviderDoctorArguments(args: string[]): ProviderDoctorArguments {
  let live = false;
  let consumeCredit = false;
  let hiringTargetsPath: string | undefined;
  let redditThreadUrl: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--live") {
      live = true;
      continue;
    }
    if (argument === "--consume-credit") {
      consumeCredit = true;
      continue;
    }
    if (argument === "--hiring-targets") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--hiring-targets requires a public target fixture file");
      }
      if (hiringTargetsPath !== undefined) {
        throw new Error("--hiring-targets may be specified only once");
      }
      hiringTargetsPath = value;
      index += 1;
      continue;
    }
    if (argument === "--reddit-thread") {
      const value = args[index + 1];
      if (!value || value.startsWith("--"))
        throw new Error("--reddit-thread requires one reviewed public Reddit thread URL");
      if (redditThreadUrl !== undefined)
        throw new Error("--reddit-thread may be specified only once");
      if (redditPostRef(value) === undefined)
        throw new Error("--reddit-thread requires a public Reddit /comments/<post-id>/ URL");
      redditThreadUrl = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown provider doctor option: ${argument ?? ""}`);
  }
  if (consumeCredit && !live) throw new Error("--consume-credit requires --live");
  if (hiringTargetsPath !== undefined && !live) {
    throw new Error("--hiring-targets requires --live");
  }
  if (redditThreadUrl !== undefined && !live) {
    throw new Error("--reddit-thread requires --live");
  }
  return {
    live,
    consumeCredit,
    ...(hiringTargetsPath === undefined ? {} : { hiringTargetsPath }),
    ...(redditThreadUrl === undefined ? {} : { redditThreadUrl }),
  };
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

async function sourceAdapterConfigurationResults(
  environment: NodeJS.ProcessEnv,
): Promise<ProviderDoctorResultV1[]> {
  const configuration = parseSourceAdapterConfiguration(environment);
  const registry = new SourceAdapterRegistry();
  let videoCapability: Awaited<ReturnType<YtDlpClient["capability"]>> | undefined;
  let diggCapability: Awaited<ReturnType<DiggAiCliAdapter["capability"]>> | undefined;
  try {
    videoCapability = await new YtDlpClient(configuration, { environment }).capability();
  } catch {
    videoCapability = undefined;
  }
  try {
    diggCapability = await new DiggAiCliAdapter(configuration, { environment }).capability();
  } catch {
    diggCapability = undefined;
  }
  return [
    ...registry.listByFamily("hiring"),
    ...registry.listByFamily("community"),
    ...registry.listByFamily("developer"),
    ...registry.listByFamily("video"),
    ...registry.listByFamily("specialized"),
  ].map((capability) => {
    const authMissing =
      capability.authentication.required &&
      (capability.adapterId === "smartrecruiters_posting_api"
        ? configuration.smartRecruiters.apiKey === undefined
        : capability.sourceFamily === "developer"
          ? configuration.github.token === undefined
          : false);
    const redditDisabled = capability.sourceFamily === "community" && !configuration.reddit.enabled;
    const arcticDisabled =
      capability.adapterId === "reddit_arctic_score_backfill" &&
      !configuration.reddit.arcticEnabled;
    const githubDisabled = capability.sourceFamily === "developer" && !configuration.github.enabled;
    const videoDisabled = capability.sourceFamily === "video" && !configuration.youtube.enabled;
    const specializedDisabled =
      capability.sourceFamily === "specialized" &&
      (!configuration.specialized.enabled ||
        (capability.adapterId === "arxiv_public_api" && !configuration.specialized.arxivEnabled) ||
        (capability.adapterId === "techmeme_public_archive" &&
          !configuration.specialized.techmemeEnabled) ||
        (capability.adapterId === "digg_ai_clusters" && !configuration.specialized.diggEnabled));
    const dependencyMissing =
      (capability.sourceFamily === "video" &&
        (videoCapability === undefined ||
          !videoCapability.detected ||
          !videoCapability.compatible)) ||
      (capability.adapterId === "digg_ai_clusters" &&
        !specializedDisabled &&
        (diggCapability === undefined || !diggCapability.detected || !diggCapability.compatible));
    const configured =
      !authMissing &&
      !redditDisabled &&
      !arcticDisabled &&
      !githubDisabled &&
      !videoDisabled &&
      !specializedDisabled;
    const available = configured && !dependencyMissing;
    const state: ProviderHealthState = authMissing
      ? "auth_missing"
      : !configured
        ? "unconfigured"
        : dependencyMissing
          ? "dependency_missing"
          : "healthy";
    return ProviderDoctorResultV1Schema.parse({
      providerId: capability.adapterId,
      configured,
      available,
      healthState: state,
      checks: [
        {
          id: "registration",
          passed: true,
          safeMessage: `Adapter is registered in source-adapter registry ${capability.adapterVersion}.`,
        },
        {
          id: "capability",
          passed: ["hiring", "community", "developer", "video", "specialized"].includes(
            capability.sourceFamily,
          ),
          safeMessage: `Access category is ${capability.accessCategory}; request and item limits are bounded.`,
        },
        {
          id: "authentication",
          passed: !authMissing,
          safeMessage: authMissing
            ? "Required authentication is not configured; public fallbacks remain available."
            : capability.authentication.required
              ? "Required authentication is configured without exposing its value."
              : "No authentication is required.",
        },
        ...(capability.sourceFamily === "community"
          ? [
              {
                id: "reddit_policy",
                passed: configured,
                safeMessage: configured
                  ? `Reddit ${configuration.reddit.depth} depth and bounded keyless budgets are valid; no Reddit login or OAuth is configured.`
                  : "The Reddit route is disabled by configuration.",
              },
            ]
          : []),
        ...(capability.sourceFamily === "developer"
          ? [
              {
                id: "github_policy",
                passed: configured,
                safeMessage: configured
                  ? `GitHub ${configuration.github.depth} depth is public-only and read-only; token presence is ${configuration.github.token === undefined ? "absent (anonymous fallback enabled)" : "configured"}.`
                  : authMissing
                    ? "Optional GitHub Discussions authentication is missing; public REST GitHub remains available."
                    : "The GitHub developer source family is disabled by configuration.",
              },
            ]
          : []),
        ...(capability.sourceFamily === "video"
          ? [
              {
                id: "yt_dlp_binary",
                passed: available,
                safeMessage: !configuration.youtube.enabled
                  ? "YouTube video intelligence is disabled by configuration."
                  : videoCapability?.detected !== true
                    ? "yt-dlp is missing; the engine never auto-installs external provider binaries."
                    : videoCapability.compatible
                      ? `yt-dlp ${videoCapability.version ?? "unknown"} is detected and compatible; local path is intentionally not reported.`
                      : `yt-dlp ${videoCapability.version ?? "unknown"} is below the supported compatibility policy.`,
              },
              {
                id: "youtube_policy",
                passed: configured,
                safeMessage: `YouTube ${configuration.youtube.depth} depth uses --ignore-config, --no-cookies, metadata/text-only operations, bounded output, and zero paid credits.`,
              },
            ]
          : []),
        ...(capability.sourceFamily === "specialized"
          ? [
              {
                id: "specialized_policy",
                passed: configured,
                safeMessage: !configuration.specialized.enabled
                  ? "Universal specialized-source intelligence is disabled by configuration."
                  : capability.adapterId === "digg_ai_clusters"
                    ? diggCapability?.detected === true && diggCapability.compatible
                      ? `Optional digg-pp-cli ${diggCapability.version ?? "unknown"} is detected with a proven machine-readable search capability; local path is intentionally not reported.`
                      : "Optional digg-pp-cli is missing or incompatible; the engine never auto-installs it and other specialized routes remain available."
                    : `Specialized source route ${capability.adapterId} is bounded, public, read-only, and uses zero paid credits.`,
              },
            ]
          : []),
      ],
      liveProbePerformed: false,
      paidRequestConsumed: false,
      suggestedFixes:
        state === "dependency_missing"
          ? capability.adapterId === "digg_ai_clusters"
            ? [
                "Optional Digg AI enrichment is unavailable. Install a compatible digg-pp-cli separately only if this enrichment is desired; discovery runs never auto-install it.",
              ]
            : [
                "Install a compatible yt-dlp separately as an operator dependency; discovery runs never auto-install it.",
              ]
          : fixes(state, capability.adapterId),
    });
  });
}

function hiringAdapters(): Map<string, HiringProviderAdapter> {
  const adapters: HiringProviderAdapter[] = [
    new GreenhousePublicJobsAdapter(),
    new AshbyPublicJobsAdapter(),
    new LeverPublicJobsAdapter(),
    new WorkablePublicJobsAdapter(),
    new SmartRecruitersPostingApiAdapter(),
  ];
  return new Map(adapters.map((adapter) => [adapter.id, adapter]));
}

async function liveHiringChecks(input: {
  environment: NodeJS.ProcessEnv;
  targets: HiringDoctorTarget[] | undefined;
  http: ProviderHttpClient;
  now: () => number;
}): Promise<ProviderDoctorResultV1[]> {
  const configuration = parseSourceAdapterConfiguration(input.environment);
  const targets = input.targets ?? [];
  const adapters = hiringAdapters();
  const registry = new SourceAdapterRegistry();
  const results: ProviderDoctorResultV1[] = [];
  for (const capability of registry.listByFamily("hiring")) {
    const target = targets.find((candidate) => candidate.providerId === capability.adapterId);
    if (
      capability.adapterId === "jobposting_jsonld" ||
      capability.adapterId === "generic_careers_page"
    ) {
      results.push(
        ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: true,
          available: false,
          healthState: "target_required",
          checks: [
            {
              id: "target",
              passed: false,
              safeMessage:
                "This fallback requires existing extracted or structured content and is covered by integration tests rather than an arbitrary network probe.",
            },
          ],
          liveProbePerformed: false,
          paidRequestConsumed: false,
          suggestedFixes: [
            "Run the end-to-end hiring integration proof with a public target fixture.",
          ],
        }),
      );
      continue;
    }
    if (
      capability.adapterId === "smartrecruiters_posting_api" &&
      configuration.smartRecruiters.apiKey === undefined
    ) {
      results.push(
        ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: false,
          available: false,
          healthState: "auth_missing",
          checks: [
            {
              id: "authentication",
              passed: false,
              safeMessage:
                "SmartRecruiters authentication is absent; no key value was printed and public fallbacks remain available.",
            },
          ],
          liveProbePerformed: false,
          paidRequestConsumed: false,
          suggestedFixes: fixes("auth_missing", capability.adapterId),
        }),
      );
      continue;
    }
    if (target === undefined) {
      results.push(
        ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: true,
          available: false,
          healthState: "target_required",
          checks: [
            {
              id: "target",
              passed: false,
              safeMessage:
                "No public board target was supplied; Provider Doctor did not guess or probe an arbitrary company.",
            },
          ],
          liveProbePerformed: false,
          paidRequestConsumed: false,
          suggestedFixes: ["Provide a reviewed public board identifier through --hiring-targets."],
        }),
      );
      continue;
    }
    const adapter = adapters.get(capability.adapterId);
    if (adapter === undefined) continue;
    const started = input.now();
    const targetId = `doctor_target_${capability.adapterId}`;
    const boardUrl = target.publicBoardUrl;
    const board: JobBoardSourceV1 = {
      boardId: deterministicJobBoardId({
        requestId: "provider_doctor",
        targetId,
        providerId: capability.adapterId,
        publicBoardUrl: boardUrl,
      }),
      targetId,
      providerId: target.providerId,
      accessCategory: capability.accessCategory,
      boardSlug: target.boardSlug,
      ...(target.providerRegion === undefined ? {} : { providerRegion: target.providerRegion }),
      publicBoardUrl: boardUrl,
      companyNameHint: target.companyName,
      ...(target.companyDomain === undefined ? {} : { companyDomainHint: target.companyDomain }),
      relationshipConfidence: 1,
      relationshipEvidence: [
        {
          type: "board_metadata_match",
          description: "Operator-supplied public Provider Doctor target.",
          confidence: 1,
        },
      ],
      status: "validated",
      limitations: [
        "Provider Doctor validates only the supplied public target and never guesses company boards.",
      ],
    };
    try {
      const outcome = await adapter.retrieve({ board, configuration, client: input.http });
      results.push(
        ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: true,
          available: true,
          reachable: true,
          healthState: outcome.outcome === "partial" ? "degraded" : "healthy",
          checks: [
            {
              id: "live_probe",
              passed: true,
              safeMessage: `Public target returned ${String(outcome.rawJobs.length)} normalized posting candidate(s).`,
            },
          ],
          liveProbePerformed: true,
          paidRequestConsumed: false,
          latencyMs: Math.max(0, input.now() - started),
          suggestedFixes: [],
        }),
      );
    } catch (error) {
      const state = stateForError(error);
      results.push(
        ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: true,
          available: false,
          reachable: false,
          healthState: state,
          checks: [
            {
              id: "live_probe",
              passed: false,
              safeMessage: "The supplied public target did not return a valid provider response.",
            },
          ],
          liveProbePerformed: true,
          paidRequestConsumed: false,
          latencyMs: Math.max(0, input.now() - started),
          safeError: safeErrorMessage(
            error,
            [configuration.smartRecruiters.apiKey].filter((value): value is string =>
              Boolean(value),
            ),
          ),
          suggestedFixes: fixes(state, capability.adapterId),
        }),
      );
    }
  }
  return results;
}

function communityDoctorState(outcome: string): ProviderHealthState {
  if (outcome === "success" || outcome === "zero_results") return "healthy";
  if (outcome === "partial") return "degraded";
  if (outcome === "rate_limited") return "rate_limited";
  if (outcome === "challenge_detected") return "challenge_detected";
  if (outcome === "schema_drift") return "schema_drift";
  if (outcome === "budget_exhausted") return "degraded";
  return "network_blocked";
}

function communityDoctorResult(input: {
  providerId: string;
  outcome: string;
  attempted: boolean;
  durationMs: number;
  safeFailureCode?: string;
  safeFailureMessage?: string;
}): ProviderDoctorResultV1 {
  const state = input.attempted ? communityDoctorState(input.outcome) : "target_required";
  return ProviderDoctorResultV1Schema.parse({
    providerId: input.providerId,
    configured: true,
    available: state === "healthy" || state === "degraded",
    ...(input.attempted ? { reachable: state !== "network_blocked" } : {}),
    healthState: state,
    checks: [
      {
        id: input.attempted ? "live_probe" : "target",
        passed: state === "healthy" || state === "degraded",
        safeMessage:
          input.safeFailureMessage ??
          (input.attempted
            ? `Bounded keyless Reddit probe completed with ${input.outcome}.`
            : "A reviewed safe Reddit thread is required before this route is probed."),
      },
    ],
    liveProbePerformed: input.attempted,
    paidRequestConsumed: false,
    ...(input.attempted ? { latencyMs: input.durationMs } : {}),
    ...(input.safeFailureCode === undefined ? {} : { safeError: input.safeFailureCode }),
    suggestedFixes:
      state === "target_required"
        ? ["Supply a reviewed public Reddit /comments/<post-id>/ URL through --reddit-thread."]
        : fixes(state, input.providerId),
  });
}

async function liveCommunityChecks(input: {
  environment: NodeJS.ProcessEnv;
  redditThreadUrl?: string;
  fetchImplementation?: typeof fetch;
  nowIso: () => string;
}): Promise<ProviderDoctorResultV1[]> {
  const configuration = parseSourceAdapterConfiguration(input.environment);
  if (!configuration.reddit.enabled) {
    return new SourceAdapterRegistry().listByFamily("community").map((capability) =>
      configuredResult({
        providerId: capability.adapterId,
        configured: false,
        safeMessage: "Reddit community intelligence is disabled by configuration.",
      }),
    );
  }
  const clients = createCommunityHttpClients(
    configuration,
    input.environment,
    input.fetchImplementation ?? fetch,
  );
  const observedAt = input.nowIso();
  const query = CommunityQueryV1Schema.parse({
    queryId: "doctor_reddit_query",
    query: "TypeScript",
    intent: "general_discussion",
    sourceConcepts: ["TypeScript"],
    primaryEntity: "TypeScript",
    importance: 1,
    selected: true,
    selectionReasons: ["Fixed safe Provider Doctor topic."],
    limitations: [],
  });
  const target = SubredditTargetV1Schema.parse({
    targetId: "doctor_subreddit_typescript",
    subreddit: "typescript",
    type: "explicit",
    source: "user_input",
    confidence: 1,
    dedicated: false,
    selectionReasons: ["Fixed safe technical Provider Doctor target."],
    limitations: [],
  });
  const rssUrl = buildRedditRssUrl({ query, target, timeframe: "week" });
  const rss = await fetchRedditRss({
    clients,
    configuration,
    query,
    target,
    url: rssUrl,
    observedAt,
  });
  const listing = await fetchShredditListing({
    clients,
    configuration,
    query,
    target,
    sort: "top",
    timeframe: "week",
    observedAt,
  });
  const results = [
    communityDoctorResult({
      providerId: "reddit_rss_search",
      outcome: rss.attempt.outcome,
      attempted: true,
      durationMs: rss.attempt.durationMs,
      ...(rss.attempt.safeFailureCode === undefined
        ? {}
        : { safeFailureCode: rss.attempt.safeFailureCode }),
      ...(rss.attempt.safeFailureMessage === undefined
        ? {}
        : { safeFailureMessage: rss.attempt.safeFailureMessage }),
    }),
    communityDoctorResult({
      providerId: "reddit_shreddit_listing",
      outcome: listing.attempt.outcome,
      attempted: true,
      durationMs: listing.attempt.durationMs,
      ...(listing.attempt.safeFailureCode === undefined
        ? {}
        : { safeFailureCode: listing.attempt.safeFailureCode }),
      ...(listing.attempt.safeFailureMessage === undefined
        ? {}
        : { safeFailureMessage: listing.attempt.safeFailureMessage }),
    }),
  ];
  if (input.redditThreadUrl === undefined) {
    results.push(
      communityDoctorResult({
        providerId: "reddit_shreddit_comments",
        outcome: "target_required",
        attempted: false,
        durationMs: 0,
      }),
      communityDoctorResult({
        providerId: "reddit_arctic_score_backfill",
        outcome: "target_required",
        attempted: false,
        durationMs: 0,
      }),
    );
    return results;
  }
  const comments = await fetchShredditComments({
    threadUrl: input.redditThreadUrl,
    clients,
    configuration,
    maximumComments: 1,
    observedAt,
  });
  results.push(
    communityDoctorResult({
      providerId: "reddit_shreddit_comments",
      outcome: comments.attempt.outcome,
      attempted: true,
      durationMs: comments.attempt.durationMs,
      ...(comments.attempt.safeFailureCode === undefined
        ? {}
        : { safeFailureCode: comments.attempt.safeFailureCode }),
      ...(comments.attempt.safeFailureMessage === undefined
        ? {}
        : { safeFailureMessage: comments.attempt.safeFailureMessage }),
    }),
  );
  const ref = redditPostRef(input.redditThreadUrl);
  if (ref === undefined || !configuration.reddit.arcticEnabled) {
    results.push(
      configuredResult({
        providerId: "reddit_arctic_score_backfill",
        configured: false,
        safeMessage:
          "Arctic Shift backfill is disabled or no controlled Reddit post ID was available.",
      }),
    );
    return results;
  }
  const arctic = await fetchArcticBackfill({
    postIds: [ref.postId],
    clients,
    configuration,
    observedAt,
  });
  const attempt = arctic.attempts[0];
  results.push(
    attempt === undefined
      ? communityDoctorResult({
          providerId: "reddit_arctic_score_backfill",
          outcome: "zero_results",
          attempted: true,
          durationMs: 0,
        })
      : communityDoctorResult({
          providerId: "reddit_arctic_score_backfill",
          outcome: attempt.outcome,
          attempted: true,
          durationMs: attempt.durationMs,
          ...(attempt.safeFailureCode === undefined
            ? {}
            : { safeFailureCode: attempt.safeFailureCode }),
          ...(attempt.safeFailureMessage === undefined
            ? {}
            : { safeFailureMessage: attempt.safeFailureMessage }),
        }),
  );
  return results;
}

function githubDoctorState(error: unknown): ProviderHealthState {
  if (!(error instanceof GitHubDeveloperError)) return "network_blocked";
  if (error.code === "GITHUB_RATE_LIMITED") return "rate_limited";
  if (error.code === "GITHUB_SECONDARY_RATE_LIMITED") return "rate_limited";
  if (error.code === "GITHUB_AUTH_INVALID" || error.code === "GITHUB_AUTH_FORBIDDEN")
    return "auth_failed";
  if (error.code === "GITHUB_AUTH_MISSING" || error.code === "GITHUB_DISCUSSIONS_AUTH_MISSING")
    return "auth_missing";
  if (error.code === "GITHUB_SCHEMA_DRIFT") return "schema_drift";
  if (error.code === "GITHUB_TIMEOUT") return "timeout";
  return "network_blocked";
}

async function liveDeveloperChecks(input: {
  environment: NodeJS.ProcessEnv;
  fetchImplementation?: typeof fetch;
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
}): Promise<ProviderDoctorResultV1[]> {
  const configuration = parseSourceAdapterConfiguration(input.environment);
  const registry = new SourceAdapterRegistry();
  const capabilities = registry.listByFamily("developer");
  if (!configuration.github.enabled) {
    return capabilities.map((capability) =>
      configuredResult({
        providerId: capability.adapterId,
        configured: false,
        state: "unconfigured",
        safeMessage: "GitHub developer intelligence is disabled by configuration.",
      }),
    );
  }
  const api = new GitHubApiClient(configuration.github, {
    ...(input.fetchImplementation === undefined
      ? {}
      : { fetchImplementation: input.fetchImplementation }),
    ...(input.now === undefined ? {} : { now: input.now }),
    ...(input.delay === undefined ? {} : { delay: input.delay }),
  });
  const started = input.now?.() ?? Date.now();
  try {
    await api.rateLimit();
    const repository = await api.getRepository("microsoft/TypeScript");
    if (
      repository.private ||
      (repository.visibility !== undefined && repository.visibility !== "public")
    ) {
      throw new GitHubDeveloperError(
        "GITHUB_PRIVATE_RESOURCE_REJECTED",
        "Provider Doctor received a non-public repository and rejected it.",
      );
    }
    const snapshots = api.rateLimitSnapshots();
    const lowAnonymous =
      api.accessMode === "anonymous" &&
      snapshots.some((snapshot) => snapshot.remaining !== undefined && snapshot.remaining <= 2);
    return capabilities.map((capability) => {
      if (capability.adapterId === "github_discussions_graphql") {
        const authMissing = configuration.github.token === undefined;
        const enabled = configuration.github.discussionsEnabled;
        return ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: enabled && !authMissing,
          available: enabled && !authMissing,
          healthState: authMissing ? "auth_missing" : enabled ? "healthy" : "unconfigured",
          checks: [
            {
              id: "discussion_configuration",
              passed: enabled && !authMissing,
              safeMessage: authMissing
                ? "GitHub Discussions needs configured authenticated-free access; REST developer intelligence remains available."
                : enabled
                  ? "GitHub Discussions is enabled with token presence confirmed without exposing its value."
                  : "GitHub Discussions is disabled by default.",
            },
          ],
          liveProbePerformed: false,
          paidRequestConsumed: false,
          suggestedFixes: authMissing ? fixes("auth_missing", capability.adapterId) : [],
        });
      }
      return ProviderDoctorResultV1Schema.parse({
        providerId: capability.adapterId,
        configured: true,
        available: true,
        reachable: true,
        healthState: lowAnonymous ? "degraded" : "healthy",
        checks: [
          {
            id: "github_public_rest_probe",
            passed: true,
            safeMessage: `Public GitHub REST is reachable in ${api.accessMode} mode; the known public repository remained public-only.`,
          },
          {
            id: "github_rate_limit_headers",
            passed: snapshots.length > 0,
            safeMessage:
              snapshots.length > 0
                ? "GitHub rate-limit headers were observed without persisting authorization material."
                : "No GitHub rate-limit header snapshot was observed.",
          },
        ],
        liveProbePerformed: true,
        paidRequestConsumed: false,
        latencyMs: Math.max(0, (input.now?.() ?? Date.now()) - started),
        suggestedFixes: lowAnonymous
          ? ["Use smaller anonymous budgets or configure optional Project A GitHub authentication."]
          : [],
      });
    });
  } catch (error) {
    const state = githubDoctorState(error);
    return capabilities.map((capability) =>
      ProviderDoctorResultV1Schema.parse({
        providerId: capability.adapterId,
        configured:
          capability.adapterId !== "github_discussions_graphql" ||
          configuration.github.token !== undefined,
        available: false,
        reachable: false,
        healthState:
          capability.adapterId === "github_discussions_graphql" &&
          configuration.github.token === undefined
            ? "auth_missing"
            : state,
        checks: [
          {
            id: "github_public_rest_probe",
            passed: false,
            safeMessage: "The bounded public GitHub probe did not complete successfully.",
          },
        ],
        liveProbePerformed: capability.adapterId !== "github_discussions_graphql",
        paidRequestConsumed: false,
        latencyMs: Math.max(0, (input.now?.() ?? Date.now()) - started),
        safeError:
          error instanceof GitHubDeveloperError
            ? `${error.code}: ${error.message}`
            : "GITHUB_HTTP_ERROR: public GitHub probe failed.",
        suggestedFixes: fixes(state, capability.adapterId),
      }),
    );
  }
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

async function liveVideoChecks(input: {
  environment: NodeJS.ProcessEnv;
}): Promise<ProviderDoctorResultV1[]> {
  const configuration = parseSourceAdapterConfiguration(input.environment);
  const registry = new SourceAdapterRegistry();
  const capabilities = registry.listByFamily("video");
  if (!configuration.youtube.enabled) {
    return capabilities.map((capability) =>
      ProviderDoctorResultV1Schema.parse({
        providerId: capability.adapterId,
        configured: false,
        available: false,
        healthState: "unconfigured",
        checks: [
          {
            id: "youtube_policy",
            passed: false,
            safeMessage: "YouTube video intelligence is disabled by configuration.",
          },
        ],
        liveProbePerformed: false,
        paidRequestConsumed: false,
        suggestedFixes: [
          "Enable DISCOVERY_YOUTUBE_ENABLED to use the public metadata/text-only YouTube source family.",
        ],
      }),
    );
  }
  const client = new YtDlpClient(configuration, { environment: input.environment });
  const started = Date.now();
  try {
    const capability = await client.assertCompatible();
    const search = await client.search("OpenAI API tutorial", 1);
    const entries = Array.isArray(search.entries) ? search.entries : [];
    const first = entries.find(
      (entry) => entry !== null && !Array.isArray(entry) && typeof entry === "object",
    ) as Record<string, unknown> | undefined;
    const videoId =
      typeof first?.id === "string" && /^[A-Za-z0-9_-]{6,32}$/u.test(first.id)
        ? first.id
        : undefined;
    const metadata = videoId === undefined ? undefined : await client.metadata(videoId);
    const subtitleDiscovered =
      metadata !== undefined &&
      ((metadata.subtitles !== null && typeof metadata.subtitles === "object") ||
        (metadata.automatic_captions !== null && typeof metadata.automatic_captions === "object"));
    const state: ProviderHealthState = videoId === undefined ? "degraded" : "healthy";
    return capabilities.map((adapter) =>
      ProviderDoctorResultV1Schema.parse({
        providerId: adapter.adapterId,
        configured: true,
        available: true,
        reachable: true,
        healthState: state,
        checks: [
          {
            id: "yt_dlp_version",
            passed: true,
            safeMessage: `Compatible yt-dlp ${capability.version ?? "unknown"} detected; local path is intentionally omitted.`,
          },
          {
            id: "search_probe",
            passed: videoId !== undefined,
            safeMessage:
              videoId === undefined
                ? "The bounded public search returned no usable video in this probe."
                : "One bounded public YouTube search returned a usable public video ID.",
          },
          {
            id: "metadata_probe",
            passed: metadata !== undefined,
            safeMessage:
              metadata === undefined
                ? "Metadata probe was skipped because search returned no usable video."
                : "Public metadata extraction succeeded without media download or account authentication.",
          },
          {
            id: "subtitle_discovery",
            passed: metadata === undefined || subtitleDiscovered,
            safeMessage:
              metadata === undefined
                ? "Subtitle availability was not probed."
                : subtitleDiscovered
                  ? "Subtitle/automatic-caption availability metadata was inspected without downloading media."
                  : "Metadata returned without subtitle availability; this is a valid per-video state.",
          },
        ],
        liveProbePerformed: true,
        latencyMs: Math.max(0, Date.now() - started),
        paidRequestConsumed: false,
        suggestedFixes:
          state === "healthy"
            ? []
            : [
                "Retry later or run the controlled YouTube live proof; do not add cookies, proxies, or anti-bot bypasses.",
              ],
      }),
    );
  } catch (error) {
    const safe = safeYouTubeFailure(error);
    const state: ProviderHealthState =
      error instanceof YouTubeAdapterError &&
      ["YOUTUBE_BINARY_MISSING", "YOUTUBE_VERSION_UNSUPPORTED"].includes(error.code)
        ? "dependency_missing"
        : error instanceof YouTubeAdapterError && error.code === "YOUTUBE_CHALLENGE_DETECTED"
          ? "challenge_detected"
          : error instanceof YouTubeAdapterError && error.code === "YOUTUBE_RATE_LIMITED"
            ? "rate_limited"
            : error instanceof YouTubeAdapterError && error.code.includes("TIMEOUT")
              ? "timeout"
              : error instanceof YouTubeAdapterError &&
                  /OUTPUT_INVALID|TRANSCRIPT_INVALID/u.test(error.code)
                ? "schema_drift"
                : "network_blocked";
    return capabilities.map((adapter) =>
      ProviderDoctorResultV1Schema.parse({
        providerId: adapter.adapterId,
        configured: state !== "dependency_missing",
        available: false,
        healthState: state,
        checks: [
          { id: "youtube_live_probe", passed: false, safeMessage: `${safe.code}: ${safe.message}` },
        ],
        liveProbePerformed: true,
        latencyMs: Math.max(0, Date.now() - started),
        paidRequestConsumed: false,
        suggestedFixes:
          state === "dependency_missing"
            ? [
                "Install a compatible yt-dlp separately; the engine never auto-installs provider binaries.",
              ]
            : [
                "Retry the public probe later; do not use cookies, restricted-content bypasses, or proxy rotation.",
              ],
      }),
    );
  }
}

async function liveSpecializedChecks(input: {
  environment: NodeJS.ProcessEnv;
  fetchImplementation?: typeof fetch;
  delay?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}): Promise<ProviderDoctorResultV1[]> {
  const configuration = parseSourceAdapterConfiguration(input.environment);
  const registry = new SourceAdapterRegistry();
  const capabilities = registry.listByFamily("specialized");
  const fetchImplementation = input.fetchImplementation ?? fetch;
  const results: ProviderDoctorResultV1[] = [];
  const context = buildSpecializedSourceContext(
    DiscoveryRequestV1Schema.parse({
      schemaVersion: "1.0",
      artifactKind: "discovery_request.v1",
      requestId: "provider_doctor_specialized",
      goal: "evidence_collection",
      description:
        "Find current artificial intelligence research, benchmarks, technical developments, and technology attention.",
      answerRequirement: {
        outputType: "evidence_collection",
        completenessTarget: "balanced",
        evidenceRequirement: "multiple_sources",
        maximumResults: 5,
      },
      retrievalObjective: {
        recallPriority: 0.6,
        precisionPriority: 0.8,
        freshnessPriority: 0.8,
        authorityPriority: 0.9,
        diversityPriority: 0.6,
      },
      subject: {
        type: "technology",
        name: "artificial intelligence",
        description: "Public AI research and technical developments",
      },
      targetEntityTypes: ["technology"],
      temporal: { intent: "current", maxAgeDays: 30 },
      languages: ["en"],
      domainPackIds: ["technology-function"],
      discoveryMode: "free_only",
      providerPreference: "free_first",
    }),
  );
  for (const capability of capabilities) {
    const enabled =
      configuration.specialized.enabled &&
      (capability.adapterId !== "arxiv_public_api" || configuration.specialized.arxivEnabled) &&
      (capability.adapterId !== "techmeme_public_archive" ||
        configuration.specialized.techmemeEnabled) &&
      (capability.adapterId !== "digg_ai_clusters" || configuration.specialized.diggEnabled);
    if (!enabled) {
      results.push(
        ProviderDoctorResultV1Schema.parse({
          providerId: capability.adapterId,
          configured: false,
          available: false,
          healthState: "unconfigured",
          checks: [
            {
              id: "specialized_policy",
              passed: false,
              safeMessage: "This specialized source route is disabled by configuration.",
            },
          ],
          liveProbePerformed: false,
          paidRequestConsumed: false,
          suggestedFixes: [],
        }),
      );
      continue;
    }
    const started = Date.now();
    if (capability.adapterId === "arxiv_public_api") {
      try {
        const adapter = new ArxivPublicApiAdapter(configuration, {
          fetchImplementation,
          ...(input.delay === undefined ? {} : { delay: input.delay }),
          ...(input.now === undefined ? {} : { now: input.now }),
        });
        const findings = await adapter.search({
          requestId: context.requestId,
          context,
          maximumResults: 1,
        });
        results.push(
          ProviderDoctorResultV1Schema.parse({
            providerId: capability.adapterId,
            configured: true,
            available: true,
            reachable: true,
            healthState: findings.length > 0 ? "healthy" : "degraded",
            checks: [
              {
                id: "arxiv_public_atom",
                passed: true,
                safeMessage:
                  findings.length > 0
                    ? "One bounded public arXiv Atom query returned a normalized research record."
                    : "The public arXiv Atom endpoint was reachable but this bounded probe returned no record.",
              },
            ],
            liveProbePerformed: true,
            latencyMs: Math.max(0, Date.now() - started),
            paidRequestConsumed: false,
            suggestedFixes: [],
          }),
        );
      } catch (error) {
        results.push(
          ProviderDoctorResultV1Schema.parse({
            providerId: capability.adapterId,
            configured: true,
            available: false,
            reachable: false,
            healthState: "degraded",
            checks: [
              {
                id: "arxiv_public_atom",
                passed: false,
                safeMessage: "The bounded public arXiv probe degraded safely.",
              },
            ],
            liveProbePerformed: true,
            latencyMs: Math.max(0, Date.now() - started),
            paidRequestConsumed: false,
            safeError: error instanceof Error ? error.message.slice(0, 300) : "arXiv probe failed",
            suggestedFixes: ["Retry later; do not add authentication or bypass access controls."],
          }),
        );
      }
      continue;
    }
    if (capability.adapterId === "techmeme_public_archive") {
      try {
        const response = await fetchImplementation("https://www.techmeme.com/", {
          method: "GET",
          redirect: "manual",
          headers: {
            accept: "text/html,application/xhtml+xml;q=0.9",
            "user-agent": "CluvviDiscoveryDoctor/1.0",
          },
          signal: AbortSignal.timeout(Math.min(configuration.specialized.requestTimeoutMs, 10_000)),
        });
        await response.body?.cancel();
        const healthy = response.status >= 200 && response.status < 400;
        const state: ProviderHealthState =
          response.status === 429
            ? "rate_limited"
            : response.status === 403
              ? "network_blocked"
              : healthy
                ? "healthy"
                : "degraded";
        results.push(
          ProviderDoctorResultV1Schema.parse({
            providerId: capability.adapterId,
            configured: true,
            available: healthy,
            reachable: true,
            healthState: state,
            checks: [
              {
                id: "techmeme_public_reachability",
                passed: healthy,
                safeMessage: healthy
                  ? "The public Techmeme site is reachable for bounded archive/fallback use."
                  : `The public Techmeme probe returned HTTP ${String(response.status)}; no bypass was attempted.`,
              },
            ],
            liveProbePerformed: true,
            latencyMs: Math.max(0, Date.now() - started),
            responseStatus: response.status,
            paidRequestConsumed: false,
            suggestedFixes: healthy
              ? []
              : [
                  "Use the generic public fallback later; do not bypass challenges or access controls.",
                ],
          }),
        );
      } catch (error) {
        results.push(
          ProviderDoctorResultV1Schema.parse({
            providerId: capability.adapterId,
            configured: true,
            available: false,
            reachable: false,
            healthState: "network_blocked",
            checks: [
              {
                id: "techmeme_public_reachability",
                passed: false,
                safeMessage: "The public Techmeme reachability probe failed safely.",
              },
            ],
            liveProbePerformed: true,
            latencyMs: Math.max(0, Date.now() - started),
            paidRequestConsumed: false,
            safeError:
              error instanceof Error ? error.message.slice(0, 300) : "Techmeme probe failed",
            suggestedFixes: ["Retry later; do not bypass challenges or access controls."],
          }),
        );
      }
      continue;
    }
    const adapter = new DiggAiCliAdapter(configuration, { environment: input.environment });
    const digg = await adapter.capability();
    results.push(
      ProviderDoctorResultV1Schema.parse({
        providerId: capability.adapterId,
        configured: digg.detected && digg.compatible,
        available: digg.detected && digg.compatible,
        healthState: digg.detected && digg.compatible ? "healthy" : "dependency_missing",
        checks: [
          {
            id: "digg_cli_capability",
            passed: digg.detected && digg.compatible,
            safeMessage:
              digg.detected && digg.compatible
                ? `Optional digg-pp-cli ${digg.version ?? "unknown"} exposes a proven machine-readable search interface.`
                : "Optional digg-pp-cli is missing or incompatible; no runtime installation was attempted.",
          },
        ],
        liveProbePerformed: true,
        latencyMs: Math.max(0, Date.now() - started),
        paidRequestConsumed: false,
        suggestedFixes:
          digg.detected && digg.compatible
            ? []
            : [
                "Leave optional Digg enrichment disabled/unavailable, or install a compatible binary separately outside discovery runtime.",
              ],
      }),
    );
  }
  return results;
}

export async function runProviderDoctor(input: {
  args: ProviderDoctorArguments;
  environment: NodeJS.ProcessEnv;
  dependencies?: ProviderDoctorDependencies;
}): Promise<ProviderHealthReportV1> {
  const configuration = parseLiveProviderConfiguration(input.environment, "fixture_only");
  const configured = [
    ...configurationResults(configuration),
    ...(await sourceAdapterConfigurationResults(input.environment)),
  ];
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
  providers.push(
    ...(await liveHiringChecks({
      environment: input.environment,
      targets: input.dependencies?.hiringTargets,
      http,
      now,
    })),
  );
  providers.push(
    ...(await liveCommunityChecks({
      environment: input.environment,
      ...(input.args.redditThreadUrl === undefined
        ? {}
        : { redditThreadUrl: input.args.redditThreadUrl }),
      ...(input.dependencies?.fetchImplementation === undefined
        ? {}
        : { fetchImplementation: input.dependencies.fetchImplementation }),
      nowIso: input.dependencies?.nowIso ?? (() => new Date().toISOString()),
    })),
  );
  providers.push(
    ...(await liveDeveloperChecks({
      environment: input.environment,
      ...(input.dependencies?.fetchImplementation === undefined
        ? {}
        : { fetchImplementation: input.dependencies.fetchImplementation }),
      ...(input.dependencies?.now === undefined ? {} : { now: input.dependencies.now }),
      ...(input.dependencies?.delay === undefined ? {} : { delay: input.dependencies.delay }),
    })),
  );
  providers.push(...(await liveVideoChecks({ environment: input.environment })));
  providers.push(
    ...(await liveSpecializedChecks({
      environment: input.environment,
      ...(input.dependencies?.fetchImplementation === undefined
        ? {}
        : { fetchImplementation: input.dependencies.fetchImplementation }),
      ...(input.dependencies?.delay === undefined ? {} : { delay: input.dependencies.delay }),
      ...(input.dependencies?.now === undefined ? {} : { now: input.dependencies.now }),
    })),
  );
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
