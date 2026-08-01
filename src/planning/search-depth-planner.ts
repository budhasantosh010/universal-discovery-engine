import type { DiscoveryRequestV1, SearchDepth } from "../contracts/index.js";

export function planSearchDepth(request: DiscoveryRequestV1): SearchDepth {
  if (request.answerRequirement.completenessTarget === "high_recall") return "deep";
  if (request.answerRequirement.completenessTarget === "high_precision") return "shallow";
  return "standard";
}
