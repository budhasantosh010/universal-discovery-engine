import type { DiscoveryClock } from "./discovery-clock.js";
import type { DiscoveryIdGenerator } from "./discovery-id-generator.js";
import type { DomainPackRegistry } from "../domain/index.js";
import type { ProviderRegistry } from "../providers/index.js";
import type { SourceAtlasRegistry } from "../sources/index.js";

export interface DiscoveryRunContext {
  clock: DiscoveryClock;
  idGenerator: DiscoveryIdGenerator;
  domainPacks: DomainPackRegistry;
  providers: ProviderRegistry;
  sourceAtlas: SourceAtlasRegistry;
}
