import type { DiscoveryRequestV1, SearchStopPolicyV1 } from "../contracts/index.js";

export function buildStopPolicy(request: DiscoveryRequestV1): SearchStopPolicyV1 {
  return {
    maximumQueries:
      request.discoveryMode === "paid_deep" ? 60 : request.discoveryMode === "balanced" ? 40 : 25,
    maximumResults: request.answerRequirement.maximumResults ?? 50,
    maximumExpansionDepth: 0,
    ...(request.discoveryMode !== "free_only"
      ? { maximumPaidCredits: request.discoveryMode === "paid_deep" ? 100 : 10 }
      : {}),
    stopWhenNoNewResultsForRounds: 2,
    stopWhenDuplicateRatioAbove: 0.8,
  };
}
