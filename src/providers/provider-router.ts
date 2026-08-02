import type { LiveProviderConfiguration } from "../config/index.js";
import type { SearchExecutionPlanV1 } from "../contracts/index.js";
import type { DiscoveryProvider } from "./discovery-provider.js";
import type { ProviderRegistry } from "./provider-registry.js";

export interface ProviderRoute {
  providers: DiscoveryProvider[];
  behavior: "single" | "fallback" | "fanout";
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

function compatible(provider: DiscoveryProvider, plan: SearchExecutionPlanV1): boolean {
  return (
    provider.capabilities.sourceZones.includes(plan.sourceZone) &&
    provider.capabilities.searchMethods.includes(plan.searchMethod)
  );
}

function configuredProvider(
  providerId: "hacker_news_algolia" | "tavily_search" | "brave_web_search",
  plan: SearchExecutionPlanV1,
  registry: ProviderRegistry,
  configuration: LiveProviderConfiguration,
): DiscoveryProvider | undefined {
  if (!configuration.enabledProviders.includes(providerId)) return undefined;
  const provider = registry.get(providerId);
  return provider && compatible(provider, plan) ? provider : undefined;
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
    return {
      providers: hackerNews ? [hackerNews] : [],
      behavior: "single",
      minimumUsefulResults: 1,
    };
  }

  if (!BROAD_SOURCE_ZONES.has(plan.sourceZone)) {
    return { providers: [], behavior: "single", minimumUsefulResults: 1 };
  }
  const tavily = configuredProvider("tavily_search", plan, registry, configuration);
  const brave = configuredProvider("brave_web_search", plan, registry, configuration);
  const providers = [tavily, brave].filter((provider): provider is DiscoveryProvider =>
    Boolean(provider),
  );
  if (configuration.broadProviderStrategy === "fanout") {
    return { providers, behavior: "fanout", minimumUsefulResults: 2 };
  }
  const ordered =
    configuration.broadProviderStrategy === "brave_first" ? [brave, tavily] : [tavily, brave];
  return {
    providers: ordered.filter((provider): provider is DiscoveryProvider => Boolean(provider)),
    behavior: "fallback",
    minimumUsefulResults: 2,
  };
}
