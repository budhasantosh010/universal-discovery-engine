import type { DomainContextV1, SearchSubproblemV1, SourceZone } from "../contracts/index.js";

export function planSourceZones(
  subproblem: SearchSubproblemV1,
  context: DomainContextV1,
): SourceZone[] {
  return [...new Set([...subproblem.preferredSourceZones, ...context.preferredSourceZones])];
}
