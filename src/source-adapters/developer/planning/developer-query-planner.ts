import type { DiscoveryRequestV1 } from "../../../contracts/index.js";
import type { DeveloperQueryIntentV1, DeveloperQueryV1 } from "../../contracts/developer.js";
import { deterministicDeveloperQueryId } from "../../contracts/developer-identity.js";
import {
  developerMissionSafetyExcluded,
  GITHUB_QUERY_PLANNER_VERSION,
} from "../github/github-policy.js";
import { GitHubDeveloperError } from "../github/github-errors.js";
import { sanitizeGitHubSemanticQuery } from "./query-sanitizer.js";

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "about",
  "current",
  "public",
  "find",
  "research",
  "companies",
  "company",
  "developers",
  "developer",
]);
const intentTerms: Array<{ intent: DeveloperQueryIntentV1; cue: RegExp; suffix: string }> = [
  {
    intent: "integration_problem",
    cue: /integrat|api|sdk|webhook|plugin|connector|adapter|interop/iu,
    suffix: "integration error",
  },
  {
    intent: "migration",
    cue: /migrat|switch|replace|moving away|deprecated/iu,
    suffix: "migration",
  },
  {
    intent: "feature_demand",
    cue: /feature|support|missing|request|demand/iu,
    suffix: "feature request",
  },
  {
    intent: "bug",
    cue: /bug|broken|error|failure|crash|regression|exception/iu,
    suffix: "bug error",
  },
  {
    intent: "implementation_difficulty",
    cue: /implement|setup|configure|deploy|difficult|hard|documentation/iu,
    suffix: "setup configuration",
  },
  {
    intent: "alternative_search",
    cue: /alternative|replacement|instead|competitor/iu,
    suffix: "alternative replacement",
  },
  {
    intent: "performance",
    cue: /performance|latency|slow|memory|cpu|throughput|timeout/iu,
    suffix: "performance",
  },
  {
    intent: "dependency_problem",
    cue: /dependency|version conflict|package|upgrade/iu,
    suffix: "dependency version conflict",
  },
  {
    intent: "breaking_change",
    cue: /breaking|deprecated|major version|upgrade/iu,
    suffix: "breaking change",
  },
  {
    intent: "technology_adoption",
    cue: /adopt|implement using|add integration/iu,
    suffix: "adoption integration",
  },
  { intent: "security", cue: /security|vulnerab|permission|exposure/iu, suffix: "security issue" },
];

function tokens(input: string): string[] {
  return [
    ...new Set(
      (input.toLowerCase().match(/[a-z0-9][a-z0-9+.#_-]{2,}/gu) ?? []).filter(
        (word) => !STOP.has(word),
      ),
    ),
  ].slice(0, 12);
}

function primaryEntity(request: DiscoveryRequestV1): string | undefined {
  return (
    request.subject.name?.trim() ||
    request.buyerHypotheses?.find((value) => value.trim().length > 0)?.trim()
  );
}

export function planDeveloperQueries(input: {
  request: DiscoveryRequestV1;
  maximumQueries: number;
}): DeveloperQueryV1[] {
  const requestId = input.request.requestId ?? "request_unknown";
  const missionText = [
    input.request.description,
    input.request.subject.name,
    input.request.subject.description,
    ...(input.request.buyerHypotheses ?? []),
  ]
    .filter(Boolean)
    .join(" ");
  if (developerMissionSafetyExcluded(missionText)) {
    throw new GitHubDeveloperError(
      "GITHUB_PLAN_INVALID",
      "The mission is excluded from developer-source navigation by the source safety policy.",
    );
  }
  const concepts = tokens(missionText);
  const entity = primaryEntity(input.request);
  const base = [entity, ...concepts]
    .filter((value): value is string => Boolean(value))
    .slice(0, 6)
    .join(" ")
    .trim();
  const candidates: Array<{
    intent: DeveloperQueryIntentV1;
    query: string;
    importance: number;
    reason: string;
  }> = [];
  candidates.push({
    intent: "general",
    query: base || input.request.subject.description,
    importance: 0.9,
    reason: "Mission-wide developer evidence baseline.",
  });
  for (const rule of intentTerms) {
    if (rule.cue.test(missionText))
      candidates.push({
        intent: rule.intent,
        query: `${base} ${rule.suffix}`,
        importance: 0.88,
        reason: `Mission language matched ${rule.intent}.`,
      });
  }
  if (candidates.length < Math.min(input.maximumQueries, 4)) {
    for (const fallback of [
      { intent: "integration_problem" as const, suffix: "integration error" },
      { intent: "feature_demand" as const, suffix: "feature request" },
      { intent: "implementation_difficulty" as const, suffix: "setup configuration" },
      { intent: "migration" as const, suffix: "migration alternative" },
    ]) {
      if (candidates.some((entry) => entry.intent === fallback.intent)) continue;
      candidates.push({
        intent: fallback.intent,
        query: `${base} ${fallback.suffix}`,
        importance: 0.72,
        reason: "Bounded default developer-intelligence coverage.",
      });
      if (candidates.length >= Math.min(input.maximumQueries, 4)) break;
    }
  }
  const seen = new Set<string>();
  return candidates.slice(0, Math.min(8, input.maximumQueries)).flatMap((candidate) => {
    const sanitized = sanitizeGitHubSemanticQuery(candidate.query);
    const key = `${candidate.intent}:${sanitized.value.toLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const temporalField =
      input.request.temporal?.intent === "change_detection" ||
      input.request.temporal?.intent === "monitoring"
        ? "updated"
        : "created";
    return [
      {
        queryId: deterministicDeveloperQueryId({
          requestId,
          intent: candidate.intent,
          query: sanitized.value,
        }),
        plainTextQuery: sanitized.value,
        intent: candidate.intent,
        ...(entity === undefined ? {} : { primaryEntity: entity }),
        concepts,
        temporalField,
        importance: candidate.importance,
        selected: true,
        selectionReasons: [
          candidate.reason,
          `Query sanitizer ${GITHUB_QUERY_PLANNER_VERSION} retained controlled semantic text only.`,
        ],
        limitations:
          sanitized.removedQualifiers.length === 0
            ? []
            : [`Removed reserved GitHub qualifiers: ${sanitized.removedQualifiers.join(", ")}.`],
      } satisfies DeveloperQueryV1,
    ];
  });
}
