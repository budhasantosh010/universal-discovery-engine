import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  CommunityQueryV1Schema,
  type CommunityQueryIntentV1,
  type CommunityQueryV1,
} from "../../contracts/community.js";
import { deterministicCommunityQueryId } from "../../contracts/community-identity.js";
import { redditTokens } from "../reddit/relevance.js";

export const COMMUNITY_QUERY_PLANNER_VERSION = "community_query_planner@1.0.0";

const INTENT_ORDER: CommunityQueryIntentV1[] = [
  "general_discussion",
  "pain",
  "workflow_friction",
  "alternatives",
  "switching",
  "recommendation",
  "implementation",
  "pricing",
  "support",
  "feature_demand",
];

function primaryEntity(request: DiscoveryRequestV1): string {
  const name = request.subject.name?.trim();
  if (name) return name;
  const tokens = redditTokens(request.subject.description).slice(0, 5);
  return tokens.join(" ") || request.subject.type;
}

function concepts(request: DiscoveryRequestV1): string[] {
  const values = [
    request.subject.name,
    request.subject.type,
    ...redditTokens(request.subject.description).slice(0, 12),
    ...redditTokens(request.description).slice(0, 12),
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  return [...new Set(values.map((value) => value.trim()))].slice(0, 30);
}

function temporal(request: DiscoveryRequestV1, now: Date): { fromDate?: string; toDate?: string } {
  const configured = request.temporal;
  if (configured?.startDate !== undefined || configured?.endDate !== undefined) {
    return {
      ...(configured.startDate === undefined ? {} : { fromDate: configured.startDate }),
      ...(configured.endDate === undefined ? {} : { toDate: configured.endDate }),
    };
  }
  if (configured?.intent === "historical") return {};
  const days = configured?.maxAgeDays ?? 30;
  return {
    fromDate: new Date(now.getTime() - days * 86_400_000).toISOString(),
    toDate: now.toISOString(),
  };
}

function importance(intent: CommunityQueryIntentV1, mission: string): number {
  const baseline: Record<CommunityQueryIntentV1, number> = {
    general_discussion: 0.92,
    pain: 0.84,
    workflow_friction: 0.66,
    alternatives: 0.8,
    switching: 0.78,
    recommendation: 0.65,
    implementation: 0.65,
    pricing: 0.62,
    support: 0.58,
    feature_demand: 0.57,
  };
  const triggers: Record<CommunityQueryIntentV1, RegExp> = {
    general_discussion: /discussion|community|reddit|people say/iu,
    pain: /pain|frustrat|complaint|problem|annoy|broken|slow/iu,
    workflow_friction: /workflow|manual|spreadsheet|copy.?paste|repetitive|hours/iu,
    alternatives: /alternative|replace|competitor/iu,
    switching: /switch|migrat|moving away|leaving|dropping/iu,
    recommendation: /recommend|best tool|what are .* using|which software|solution/iu,
    implementation: /implement|setup|integrat|configur|deploy|migration/iu,
    pricing: /pricing|price|cost|expensive|budget/iu,
    support: /support|customer service|ticket|help/iu,
    feature_demand: /feature|missing|wish it had|needs .* support/iu,
  };
  return Math.min(1, baseline[intent] + (triggers[intent].test(mission) ? 0.35 : 0));
}

function queryText(entity: string, intent: CommunityQueryIntentV1): string {
  return {
    general_discussion: entity,
    pain: `${entity} frustrating problems`,
    workflow_friction: `${entity} workflow manual workaround`,
    alternatives: `${entity} alternatives`,
    switching: `switching from ${entity}`,
    recommendation: `${entity} recommendations best tool`,
    implementation: `${entity} implementation setup integration`,
    pricing: `${entity} pricing expensive`,
    support: `${entity} support problems`,
    feature_demand: `${entity} missing feature request`,
  }[intent];
}

export function planCommunityQueries(input: {
  request: DiscoveryRequestV1;
  configuration: SourceAdapterConfiguration;
  now?: Date;
}): CommunityQueryV1[] {
  const now = input.now ?? new Date();
  const entity = primaryEntity(input.request);
  const sourceConcepts = concepts(input.request);
  const mission = `${input.request.description} ${input.request.subject.description} ${(input.request.buyerHypotheses ?? []).join(" ")}`;
  const range = temporal(input.request, now);
  const candidates = INTENT_ORDER.map((intent) => {
    const query = queryText(entity, intent);
    const score = importance(intent, mission);
    return { intent, query, importance: score };
  });
  const selected = new Set(
    [...candidates]
      .sort(
        (left, right) =>
          right.importance - left.importance ||
          INTENT_ORDER.indexOf(left.intent) - INTENT_ORDER.indexOf(right.intent),
      )
      .slice(0, input.configuration.reddit.maximumQueries)
      .map((candidate) => candidate.intent),
  );
  return candidates.map((candidate) =>
    CommunityQueryV1Schema.parse({
      queryId: deterministicCommunityQueryId({
        requestId: input.request.requestId ?? "request",
        intent: candidate.intent,
        query: candidate.query,
      }),
      query: candidate.query,
      intent: candidate.intent,
      sourceConcepts,
      primaryEntity: entity,
      importance: candidate.importance,
      ...range,
      selected: selected.has(candidate.intent),
      selectionReasons: selected.has(candidate.intent)
        ? [
            `Selected by ${COMMUNITY_QUERY_PLANNER_VERSION} within the bounded query budget.`,
            candidate.importance >= 0.9
              ? "Mission wording or baseline priority makes this a high-value Reddit query."
              : "Selected after deterministic intent ranking.",
          ]
        : ["Not selected because a higher-priority query filled the bounded Reddit query budget."],
      limitations: [
        "Query planning is deterministic lexical planning and does not infer hidden user intent.",
      ],
    }),
  );
}

export function primaryCommunityEntity(request: DiscoveryRequestV1): string {
  return primaryEntity(request);
}
