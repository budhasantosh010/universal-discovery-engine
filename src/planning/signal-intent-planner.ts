import type { DomainContextV1, SearchSubproblemV1, SignalIntent } from "../contracts/index.js";

export function planSignalIntents(
  subproblem: SearchSubproblemV1,
  context: DomainContextV1,
): SignalIntent[] {
  return [...new Set([subproblem.signalIntent, ...context.preferredSignalIntents])];
}
