import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  VideoQueryV1Schema,
  type VideoQueryIntentV1,
  type VideoQueryV1,
} from "../../contracts/video.js";
import { deterministicVideoQueryId } from "../../contracts/video-identity.js";

export const VIDEO_QUERY_PLANNER_VERSION = "video_query_planner@1.0.0";

const INTENT_ORDER: VideoQueryIntentV1[] = [
  "general",
  "review",
  "comparison",
  "complaint",
  "switching",
  "alternative",
  "implementation",
  "tutorial",
  "migration",
  "pricing",
  "case_study",
  "expert_interview",
];

function tokens(value: string): string[] {
  return [
    ...new Set(
      (value.toLowerCase().match(/[a-z0-9][a-z0-9+._-]{1,}/gu) ?? []).filter(
        (token) => token.length >= 2,
      ),
    ),
  ];
}

export function primaryVideoEntity(request: DiscoveryRequestV1): string {
  return (
    request.subject.name?.trim() ||
    tokens(request.subject.description).slice(0, 5).join(" ") ||
    request.subject.type
  );
}

function concepts(request: DiscoveryRequestV1): string[] {
  return [
    ...new Set(
      [
        request.subject.name,
        request.subject.type,
        ...tokens(request.subject.description).slice(0, 14),
        ...tokens(request.description).slice(0, 14),
        ...(request.buyerHypotheses ?? []).flatMap(tokens).slice(0, 8),
      ]
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim()),
    ),
  ].slice(0, 40);
}

function importance(intent: VideoQueryIntentV1, mission: string): number {
  const baseline: Record<VideoQueryIntentV1, number> = {
    general: 0.95,
    review: 0.72,
    comparison: 0.7,
    complaint: 0.72,
    switching: 0.78,
    alternative: 0.75,
    implementation: 0.76,
    tutorial: 0.62,
    migration: 0.72,
    pricing: 0.62,
    case_study: 0.68,
    expert_interview: 0.55,
  };
  const trigger: Record<VideoQueryIntentV1, RegExp> = {
    general: /video|youtube|explain|overview/iu,
    review: /review|experience|opinion/iu,
    comparison: /compare|versus|\bvs\b|competitor/iu,
    complaint: /complaint|problem|pain|frustrat|broken/iu,
    switching: /switch|leaving|replace/iu,
    alternative: /alternative|competitor|replacement/iu,
    implementation: /implement|setup|integration|deploy|configuration/iu,
    tutorial: /tutorial|how to|guide|walkthrough/iu,
    migration: /migrat|move from|move to/iu,
    pricing: /price|pricing|cost|expensive|budget/iu,
    case_study: /case study|result|outcome|success/iu,
    expert_interview: /expert|interview|podcast|conversation/iu,
  };
  return Math.min(1, baseline[intent] + (trigger[intent].test(mission) ? 0.25 : 0));
}

function queryText(entity: string, intent: VideoQueryIntentV1): string {
  return {
    general: entity,
    review: `${entity} review experience`,
    comparison: `${entity} comparison vs alternatives`,
    complaint: `${entity} problems complaints`,
    switching: `switching from ${entity}`,
    alternative: `${entity} alternatives`,
    implementation: `${entity} implementation setup`,
    tutorial: `${entity} tutorial`,
    migration: `${entity} migration`,
    pricing: `${entity} pricing cost`,
    case_study: `${entity} case study results`,
    expert_interview: `${entity} expert interview`,
  }[intent];
}

export function planVideoQueries(input: {
  request: DiscoveryRequestV1;
  configuration: SourceAdapterConfiguration;
}): VideoQueryV1[] {
  const entity = primaryVideoEntity(input.request);
  const mission = `${input.request.description} ${input.request.subject.description} ${(input.request.buyerHypotheses ?? []).join(" ")}`;
  const sourceConcepts = concepts(input.request);
  const candidates = INTENT_ORDER.map((intent) => ({
    intent,
    query: queryText(entity, intent),
    importance: importance(intent, mission),
  }));
  const ranked = [...candidates].sort(
    (a, b) =>
      b.importance - a.importance ||
      INTENT_ORDER.indexOf(a.intent) - INTENT_ORDER.indexOf(b.intent),
  );
  const boundedCandidates = ranked.slice(0, 8);
  const selected = new Set(
    boundedCandidates
      .slice(0, input.configuration.youtube.maximumQueries)
      .map((candidate) => candidate.intent),
  );
  return boundedCandidates.map((candidate) =>
    VideoQueryV1Schema.parse({
      queryId: deterministicVideoQueryId({
        requestId: input.request.requestId ?? "request",
        intent: candidate.intent,
        query: candidate.query,
      }),
      query: candidate.query,
      intent: candidate.intent,
      concepts: sourceConcepts,
      primaryEntity: entity,
      importance: candidate.importance,
      selected: selected.has(candidate.intent),
      selectionReasons: selected.has(candidate.intent)
        ? [`Selected by ${VIDEO_QUERY_PLANNER_VERSION} within the bounded YouTube query budget.`]
        : ["A higher-priority video intent filled the bounded query budget."],
      limitations: [
        "Video query planning is deterministic lexical planning; it does not infer hidden user intent.",
      ],
    }),
  );
}
