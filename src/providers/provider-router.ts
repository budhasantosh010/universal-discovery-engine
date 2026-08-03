import type {
  FreeSearchProviderId,
  LiveProviderConfiguration,
  LiveProviderId,
  PaidProviderId,
} from "../config/index.js";
import type { SearchExecutionPlanV1 } from "../contracts/index.js";
import type { DiscoveryProvider } from "./discovery-provider.js";
import { ProviderError } from "./provider-error.js";
import type { ProviderRegistry } from "./provider-registry.js";

export interface ProviderRoute {
  providers: DiscoveryProvider[];
  freeProviders: DiscoveryProvider[];
  paidProviders: DiscoveryProvider[];
  freeProviderOrder: FreeSearchProviderId[];
  paidProviderOrder: PaidProviderId[];
  behavior: "single" | "fallback" | "fanout" | "policy";
  minimumUsefulResults: number;
}

const HN_SOURCE_ZONES = new Set(["forums_communities", "deep_comments", "developer_ecosystem"]);
const BROAD_SOURCE_ZONES = new Set([
  "general_web",
  "search_results",
  "company_websites",
  "industry_publications",
  "news_media",
]);
const FREE_LADDER: FreeSearchProviderId[] = [
  "searxng_search",
  "duckduckgo_html_search",
  "startpage_html_search",
];

function compatible(provider: DiscoveryProvider, plan: SearchExecutionPlanV1): boolean {
  return (
    provider.capabilities.sourceZones.includes(plan.sourceZone) &&
    provider.capabilities.searchMethods.includes(plan.searchMethod)
  );
}

function configuredProvider(
  providerId: LiveProviderId,
  plan: SearchExecutionPlanV1,
  registry: ProviderRegistry,
  configuration: LiveProviderConfiguration,
): DiscoveryProvider | undefined {
  if (!configuration.enabledProviders.includes(providerId)) return undefined;
  const provider = registry.get(providerId);
  return provider && compatible(provider, plan) ? provider : undefined;
}

export function assertProviderAllowedByPolicy(
  provider: DiscoveryProvider,
  configuration: LiveProviderConfiguration,
): void {
  if (configuration.policy === "free_only" && provider.category === "paid") {
    throw new ProviderError(
      "PAID_PROVIDER_BLOCKED_BY_POLICY",
      `${provider.id} is paid and cannot execute under free_only policy.`,
      provider.id,
    );
  }
}

function paidOrder(configuration: LiveProviderConfiguration): PaidProviderId[] {
  if (configuration.broadProviderStrategy === "brave_first") {
    return ["brave_web_search", "tavily_search"];
  }
  return ["tavily_search", "brave_web_search"];
}

export function routeProviders(
  plan: SearchExecutionPlanV1,
  registry: ProviderRegistry,
  configuration: LiveProviderConfiguration,
): ProviderRoute {
  const explicitHackerNews = /\b(?:hacker\s*news|hn)\b/i.test(plan.query);
  if (
    HN_SOURCE_ZONES.has(plan.sourceZone) ||
    (plan.sourceZone === "social_posts" && explicitHackerNews)
  ) {
    const hackerNews = configuredProvider("hacker_news_algolia", plan, registry, configuration);
    const providers = hackerNews ? [hackerNews] : [];
    return {
      providers,
      freeProviders: providers,
      paidProviders: [],
      freeProviderOrder: [],
      paidProviderOrder: [],
      behavior: "single",
      minimumUsefulResults: 1,
    };
  }

  if (!BROAD_SOURCE_ZONES.has(plan.sourceZone)) {
    return {
      providers: [],
      freeProviders: [],
      paidProviders: [],
      freeProviderOrder: [],
      paidProviderOrder: [],
      behavior: "single",
      minimumUsefulResults: 1,
    };
  }

  const freeProviderOrder = FREE_LADDER.filter((providerId) =>
    configuration.enabledProviders.includes(providerId),
  );
  const freeProviders = freeProviderOrder
    .map((providerId) => configuredProvider(providerId, plan, registry, configuration))
    .filter((provider): provider is DiscoveryProvider => Boolean(provider));
  const paidProviderOrder = paidOrder(configuration).filter((providerId) =>
    configuration.enabledProviders.includes(providerId),
  );
  const paidProviders = paidProviderOrder
    .map((providerId) => configuredProvider(providerId, plan, registry, configuration))
    .filter((provider): provider is DiscoveryProvider => Boolean(provider));

  if (configuration.policy === "free_only") {
    return {
      providers: freeProviders,
      freeProviders,
      paidProviders: [],
      freeProviderOrder,
      paidProviderOrder,
      behavior: "policy",
      minimumUsefulResults: configuration.usefulCoverage.minimumAcceptedResults,
    };
  }
  if (configuration.policy === "balanced") {
    return {
      providers: [...freeProviders, ...paidProviders],
      freeProviders,
      paidProviders,
      freeProviderOrder,
      paidProviderOrder,
      behavior: "policy",
      minimumUsefulResults: configuration.usefulCoverage.minimumAcceptedResults,
    };
  }

  const behavior = configuration.broadProviderStrategy === "fanout" ? "fanout" : "fallback";
  return {
    providers: paidProviders,
    freeProviders,
    paidProviders,
    freeProviderOrder,
    paidProviderOrder,
    behavior,
    minimumUsefulResults: 2,
  };
}
