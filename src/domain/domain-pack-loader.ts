import type { DomainPackV1 } from "./domain-pack.js";
import type { DomainPackRegistry } from "./domain-pack-registry.js";

export function loadDomainPacks(
  ids: string[] | undefined,
  registry: DomainPackRegistry,
): DomainPackV1[] {
  const requested = ids && ids.length > 0 ? ids : ["generic-business"];
  return requested.map((id) => registry.require(id));
}
