import { DomainPackRegistry } from "../domain/index.js";
import { FixtureProvider, ProviderRegistry } from "../providers/index.js";
import { SourceAtlasRegistry } from "../sources/index.js";
import { systemDiscoveryClock, type DiscoveryClock } from "./discovery-clock.js";
import { SequentialIdGenerator } from "./discovery-id-generator.js";
import type { DiscoveryRunContext } from "./discovery-run-context.js";

export function createDefaultFixtureContext(
  clock: DiscoveryClock = systemDiscoveryClock,
): DiscoveryRunContext {
  return {
    clock,
    idGenerator: new SequentialIdGenerator(),
    domainPacks: new DomainPackRegistry(),
    providers: new ProviderRegistry([new FixtureProvider(undefined, () => clock.now())]),
    sourceAtlas: new SourceAtlasRegistry(),
    providerMode: "fixture_only",
  };
}
