import type { LiveProviderConfiguration } from "../config/index.js";
import { LiveProviderExecutionStore } from "../execution/index.js";
import { ProviderHttpClient } from "../http/index.js";
import {
  BraveClient,
  BraveWebSearchProvider,
  DuckDuckGoHtmlClient,
  DuckDuckGoHtmlSearchProvider,
  HackerNewsAlgoliaClient,
  HackerNewsAlgoliaProvider,
  HackerNewsFirebaseClient,
  LiveProviderBudget,
  ProviderRegistry,
  SearxngClient,
  SearxngSearchProvider,
  StartpageHtmlClient,
  StartpageHtmlSearchProvider,
  TavilyClient,
  TavilySearchProvider,
  type DiscoveryProvider,
} from "../providers/index.js";
import { DomainPackRegistry } from "../domain/index.js";
import { SourceAtlasRegistry } from "../sources/index.js";
import { systemDiscoveryClock, type DiscoveryClock } from "./discovery-clock.js";
import { SequentialIdGenerator } from "./discovery-id-generator.js";
import type { DiscoveryRunContext } from "./discovery-run-context.js";

export interface LiveContextDependencies {
  fetchImplementation?: typeof fetch;
  delay?: (milliseconds: number) => Promise<void>;
}

export function createLiveDiscoveryContext(
  configuration: LiveProviderConfiguration,
  clock: DiscoveryClock = systemDiscoveryClock,
  dependencies: LiveContextDependencies = {},
): DiscoveryRunContext {
  if (configuration.mode !== "live_search") {
    throw new Error("createLiveDiscoveryContext requires live_search configuration.");
  }
  const executions = new LiveProviderExecutionStore();
  const budget = new LiveProviderBudget(configuration);
  const http = new ProviderHttpClient({
    ...configuration.http,
    ...(dependencies.fetchImplementation === undefined
      ? {}
      : { fetchImplementation: dependencies.fetchImplementation }),
    ...(dependencies.delay === undefined ? {} : { delay: dependencies.delay }),
  });
  const providers: DiscoveryProvider[] = [];
  const firebase = configuration.enabledProviders.includes("hacker_news_firebase")
    ? new HackerNewsFirebaseClient(http, budget, executions, () => clock.now())
    : undefined;
  if (configuration.enabledProviders.includes("hacker_news_algolia")) {
    providers.push(
      new HackerNewsAlgoliaProvider(
        new HackerNewsAlgoliaClient(http, budget, configuration.budgets.maximumResultsPerProvider),
        firebase,
        executions,
        () => clock.now(),
      ),
    );
  }
  if (
    configuration.enabledProviders.includes("searxng_search") &&
    configuration.searxng.baseUrl !== undefined
  ) {
    providers.push(
      new SearxngSearchProvider(
        new SearxngClient(
          http,
          budget,
          configuration.searxng.baseUrl,
          configuration.searxng.timeoutMs,
          configuration.responseLimits.maximumJsonBytes,
        ),
        configuration.budgets.maximumResultsPerProvider,
        executions,
        () => clock.now(),
      ),
    );
  }
  if (
    configuration.enabledProviders.includes("duckduckgo_html_search") &&
    configuration.duckDuckGo.enabled
  ) {
    providers.push(
      new DuckDuckGoHtmlSearchProvider(
        new DuckDuckGoHtmlClient(
          http,
          budget,
          configuration.duckDuckGo.timeoutMs,
          configuration.responseLimits.maximumHtmlBytes,
        ),
        configuration.budgets.maximumResultsPerProvider,
        executions,
        () => clock.now(),
      ),
    );
  }
  if (
    configuration.enabledProviders.includes("startpage_html_search") &&
    configuration.startpage.enabled
  ) {
    providers.push(
      new StartpageHtmlSearchProvider(
        new StartpageHtmlClient(
          http,
          budget,
          configuration.startpage.timeoutMs,
          configuration.responseLimits.maximumHtmlBytes,
        ),
        configuration.budgets.maximumResultsPerProvider,
        executions,
        () => clock.now(),
      ),
    );
  }
  if (
    configuration.enabledProviders.includes("tavily_search") &&
    configuration.tavily.apiKey !== undefined
  ) {
    providers.push(
      new TavilySearchProvider(
        new TavilyClient(
          http,
          budget,
          configuration.tavily.apiKey,
          configuration.budgets.maximumResultsPerProvider,
        ),
        executions,
        () => clock.now(),
      ),
    );
  }
  if (
    configuration.enabledProviders.includes("brave_web_search") &&
    configuration.brave.apiKey !== undefined
  ) {
    providers.push(
      new BraveWebSearchProvider(
        new BraveClient(
          http,
          budget,
          configuration.brave.apiKey,
          configuration.budgets.maximumResultsPerProvider,
        ),
        executions,
        () => clock.now(),
      ),
    );
  }

  return {
    clock,
    idGenerator: new SequentialIdGenerator(),
    domainPacks: new DomainPackRegistry(),
    providers: new ProviderRegistry(providers),
    sourceAtlas: new SourceAtlasRegistry(),
    providerMode: "live_search",
    liveConfiguration: configuration,
    liveExecutions: executions,
    liveBudget: budget,
  };
}
