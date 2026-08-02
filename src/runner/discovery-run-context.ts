import type { LiveProviderConfiguration, ProviderRuntimeMode } from "../config/index.js";
import type { DomainPackRegistry } from "../domain/index.js";
import type { LiveProviderExecutionStore } from "../execution/index.js";
import type { LiveProviderBudget, ProviderRegistry } from "../providers/index.js";
import type { SourceAtlasRegistry } from "../sources/index.js";
import type { DiscoveryClock } from "./discovery-clock.js";
import type { DiscoveryIdGenerator } from "./discovery-id-generator.js";

export interface DiscoveryRunContext {
  clock: DiscoveryClock;
  idGenerator: DiscoveryIdGenerator;
  domainPacks: DomainPackRegistry;
  providers: ProviderRegistry;
  sourceAtlas: SourceAtlasRegistry;
  providerMode: ProviderRuntimeMode;
  liveConfiguration?: LiveProviderConfiguration;
  liveExecutions?: LiveProviderExecutionStore;
  liveBudget?: LiveProviderBudget;
  signal?: AbortSignal;
}
