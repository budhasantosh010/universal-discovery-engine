import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { CommentCollectionArtifactV1, ThreadArtifactV1 } from "../../contracts/universal.js";
import {
  CommunitySignalsArtifactV1Schema,
  type CommunitySignalTypeV1,
  type CommunitySignalsArtifactV1,
  type CommunitySourcePlanArtifactV1,
  type CommunityThreadContextArtifactV1,
} from "../../contracts/community.js";
import {
  deterministicCommunitySignalId,
  deterministicCommunitySignalsId,
} from "../../contracts/community-identity.js";
import { redditTokens } from "../reddit/relevance.js";

export const COMMUNITY_SIGNAL_RULES_VERSION = "community_signals@1.0.0";

interface Rule {
  type: CommunitySignalTypeV1;
  ruleId: string;
  direct: RegExp[];
  contextual?: RegExp[];
  negative?: RegExp[];
  inference: string;
}

const RULES: Rule[] = [
  {
    type: "switching_intent",
    ruleId: "community.switching.v1",
    direct: [
      /\bswitching from\b/iu,
      /\bmoving away from\b/iu,
      /\bmigrating away from\b/iu,
      /\bleaving\b/iu,
      /\bdropping\b/iu,
      /\bgetting rid of\b/iu,
      /\bmoving to\b/iu,
    ],
    contextual: [/\breplace(?:ment)?\b/iu],
    negative: [
      /\bnetwork switch\b/iu,
      /\bswitch statement\b/iu,
      /\bdon['’]t need (?:an )?alternative\b/iu,
    ],
    inference: "Some public Reddit discussion may indicate active switching or migration interest.",
  },
  {
    type: "alternative_search",
    ruleId: "community.alternatives.v1",
    direct: [
      /\balternative(?:s)? to\b/iu,
      /\balternatives for\b/iu,
      /\breplacement for\b/iu,
      /\bsomething better than\b/iu,
      /\bsimilar tool to\b/iu,
      /\bwhat can replace\b/iu,
    ],
    negative: [
      /\bdon['’]t need (?:an )?alternative\b/iu,
      /\bnot looking for (?:an )?alternative\b/iu,
    ],
    inference:
      "Some public Reddit discussion may indicate people are actively looking for alternatives or replacements.",
  },
  {
    type: "recommendation_request",
    ruleId: "community.recommendation.v1",
    direct: [
      /\bwhat do you recommend\b/iu,
      /\bany recommendations\b/iu,
      /\bbest tool for\b/iu,
      /\bwhat are you using\b/iu,
      /\bwhich software\b/iu,
      /\bwhat platform\b/iu,
      /\bwhat solution\b/iu,
    ],
    inference:
      "Some public Reddit discussion contains recommendation requests relevant to the mission.",
  },
  {
    type: "pain",
    ruleId: "community.pain.v1",
    direct: [
      /\bfrustrating\b/iu,
      /\bpainful\b/iu,
      /\bannoying\b/iu,
      /\bbroken\b/iu,
      /\bwaste of time\b/iu,
      /\btakes forever\b/iu,
      /\bhours every week\b/iu,
      /\bdoesn['’]t work\b/iu,
      /\bnightmare\b/iu,
      /\btoo manual\b/iu,
    ],
    contextual: [/\bslow\b/iu, /\bhard to manage\b/iu],
    negative: [
      /\bnot frustrating\b/iu,
      /\bnot painful\b/iu,
      /\bnot annoying\b/iu,
      /\bnot broken\b/iu,
    ],
    inference: "Repeated public Reddit descriptions may indicate mission-relevant user pain.",
  },
  {
    type: "complaint",
    ruleId: "community.complaint.v1",
    direct: [
      /\bterrible\b/iu,
      /\bawful\b/iu,
      /\bworst\b/iu,
      /\bhate (?:using|this|the)\b/iu,
      /\bcomplaint\b/iu,
      /\bunacceptable\b/iu,
    ],
    negative: [
      /\bnot terrible\b/iu,
      /\bnot awful\b/iu,
      /\b(?:someone|they) said ["“'].*(?:terrible|awful).*but i disagree\b/iu,
    ],
    inference: "Some public Reddit material contains direct complaints relevant to the mission.",
  },
  {
    type: "workflow_friction",
    ruleId: "community.workflow_friction.v1",
    direct: [
      /\bmanual steps?\b/iu,
      /\bcopy\/?paste\b/iu,
      /\bcopy and paste\b/iu,
      /\bre-?entering data\b/iu,
      /\brepetitive task\b/iu,
      /\bmanual reporting\b/iu,
      /\bmanual reconciliation\b/iu,
      /\btakes hours\b/iu,
    ],
    contextual: [/\bmultiple tools\b/iu, /\bspreadsheet\b/iu],
    inference: "Several public Reddit descriptions may indicate workflow or process friction.",
  },
  {
    type: "manual_workaround",
    ruleId: "community.manual_workaround.v1",
    direct: [
      /\bmanual workaround\b/iu,
      /\bspreadsheet workaround\b/iu,
      /\bhomegrown workaround\b/iu,
      /\bhome-?grown script\b/iu,
      /\bcobbled together\b/iu,
    ],
    contextual: [
      /\busing (?:a )?spreadsheet (?:because|to work around|instead)\b/iu,
      /\bwrote (?:a )?script (?:because|to work around)\b/iu,
    ],
    inference:
      "Some public Reddit material describes manual or homegrown workarounds for a mission-relevant process problem.",
  },
  {
    type: "implementation_difficulty",
    ruleId: "community.implementation.v1",
    direct: [
      /\bhard to implement\b/iu,
      /\bsetup is difficult\b/iu,
      /\bintegration keeps failing\b/iu,
      /\bconfiguration nightmare\b/iu,
      /\bmigration difficult\b/iu,
      /\bdeployment problem\b/iu,
    ],
    contextual: [/\bhard to set up\b/iu, /\bdifficult to configure\b/iu],
    inference: "Some public Reddit discussion describes implementation or integration difficulty.",
  },
  {
    type: "pricing_concern",
    ruleId: "community.pricing.v1",
    direct: [
      /\btoo expensive\b/iu,
      /\bprice increased\b/iu,
      /\bpricing is ridiculous\b/iu,
      /\bnot worth the cost\b/iu,
      /\bcosts? too much\b/iu,
      /\bcan['’]t justify the price\b/iu,
    ],
    negative: [/\bexpensive to build (?:as )?(?:a )?company\b/iu],
    inference:
      "Some public Reddit discussion expresses a mission-relevant pricing or value concern.",
  },
  {
    type: "support_problem",
    ruleId: "community.support.v1",
    direct: [
      /\bsupport never replied\b/iu,
      /\bsupport ticket\b/iu,
      /\bcustomer service\b/iu,
      /\bcan['’]t get help\b/iu,
      /\bno response from support\b/iu,
    ],
    inference: "Some public Reddit discussion describes support or service problems.",
  },
  {
    type: "feature_request",
    ruleId: "community.feature_request.v1",
    direct: [
      /\bwish it had\b/iu,
      /\bneeds? (?:a )?feature\b/iu,
      /\bwhy doesn['’]t it support\b/iu,
      /\bfeature request\b/iu,
      /\bwould be better if\b/iu,
      /\bmissing integration\b/iu,
    ],
    inference: "Some public Reddit discussion contains feature or integration demand.",
  },
  {
    type: "competitor_dissatisfaction",
    ruleId: "community.competitor_dissatisfaction.v1",
    direct: [
      /\bfrustrated with\b/iu,
      /\bunhappy with\b/iu,
      /\b(?:hate|dislike) (?:using )?[A-Za-z0-9][A-Za-z0-9 ._-]{1,80}\b/iu,
      /\b[A-Za-z0-9][A-Za-z0-9 ._-]{1,80} (?:is|was) (?:terrible|awful|broken|too expensive)\b/iu,
    ],
    inference:
      "Some public Reddit discussion expresses dissatisfaction with a named product, company, or category.",
  },
];

interface EvidenceText {
  threadArtifactId: string;
  commentId?: string;
  author?: string;
  text: string;
  relevance: number;
  queryIntents: string[];
  engagement?: { upvotes?: number; comments?: number };
  limitations: string[];
}

function missionConcepts(request: DiscoveryRequestV1): string[] {
  const raw = [
    request.subject.name,
    request.subject.type,
    ...redditTokens(request.subject.description),
    ...redditTokens(request.description),
    ...(request.buyerHypotheses ?? []).flatMap(redditTokens),
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 1)
    .map((value) => value.toLowerCase());
  return [...new Set(raw)].slice(0, 80);
}

function missionMatch(concepts: string[], text: string): { score: number; matched: string[] } {
  const normalized = text.toLowerCase();
  const matched = concepts.filter((concept) => normalized.includes(concept)).slice(0, 30);
  const score =
    concepts.length === 0 ? 0 : Math.min(1, matched.length / Math.min(6, concepts.length));
  return { score: Number(score.toFixed(6)), matched };
}

function quotedAmbiguity(text: string): boolean {
  return /(?:someone|they|a user) (?:said|wrote|claimed)|["“][^"”]{0,120}(?:terrible|awful|frustrating|expensive)[^"”]{0,120}["”]/iu.test(
    text,
  );
}

function matchesRule(
  rule: Rule,
  text: string,
  relevance: number,
  queryIntents: string[],
): { matched: boolean; direct: boolean; ambiguity: boolean } {
  if (rule.negative?.some((pattern) => pattern.test(text)) === true)
    return { matched: false, direct: false, ambiguity: false };
  const direct = rule.direct.some((pattern) => pattern.test(text));
  const contextual = rule.contextual?.some((pattern) => pattern.test(text)) === true;
  const intentSupports = queryIntents.some((intent) => {
    if (rule.type === "switching_intent") return intent === "switching";
    if (rule.type === "alternative_search") return intent === "alternatives";
    if (rule.type === "recommendation_request") return intent === "recommendation";
    if (rule.type === "pain" || rule.type === "complaint") return intent === "pain";
    if (rule.type === "workflow_friction" || rule.type === "manual_workaround")
      return intent === "workflow_friction";
    if (rule.type === "implementation_difficulty") return intent === "implementation";
    if (rule.type === "pricing_concern") return intent === "pricing";
    if (rule.type === "support_problem") return intent === "support";
    if (rule.type === "feature_request") return intent === "feature_demand";
    return false;
  });
  const matched = direct || (contextual && (relevance >= 0.2 || intentSupports));
  return { matched, direct, ambiguity: matched && quotedAmbiguity(text) };
}

function bestEngagement(
  input: CommunityThreadContextArtifactV1["threads"][number],
): { upvotes?: number; comments?: number } | undefined {
  const priorities = {
    reddit_live_listing: 3,
    reddit_live_comments: 2,
    arctic_shift_archive: 1,
  } as const;
  const observation = [...input.engagementObservations].sort(
    (left, right) => priorities[right.source] - priorities[left.source],
  )[0];
  if (observation === undefined) return undefined;
  return {
    ...(observation.upvotes === undefined ? {} : { upvotes: observation.upvotes }),
    ...(observation.comments === undefined ? {} : { comments: observation.comments }),
  };
}

function supportingEvidence(input: {
  threads: ThreadArtifactV1[];
  threadContext: CommunityThreadContextArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
}): EvidenceText[] {
  const contextByThread = new Map(
    input.threadContext.threads.map((context) => [context.threadArtifactId, context]),
  );
  const evidence: EvidenceText[] = [];
  for (const thread of input.threads) {
    const context = contextByThread.get(thread.artifactId);
    if (context === undefined || context.contentSafety.excluded) continue;
    const engagement = bestEngagement(context);
    evidence.push({
      threadArtifactId: thread.artifactId,
      ...(thread.author?.handle === undefined ? {} : { author: thread.author.handle }),
      text: `${thread.title ?? ""}\n${thread.body ?? ""}`.trim(),
      relevance: context.relevanceScore,
      queryIntents: context.queryIntents,
      ...(engagement === undefined ? {} : { engagement }),
      limitations: context.limitations,
    });
  }
  for (const collection of input.commentCollections) {
    const context = contextByThread.get(collection.threadArtifactId);
    if (context === undefined || context.contentSafety.excluded) continue;
    const engagement = bestEngagement(context);
    for (const comment of collection.comments) {
      evidence.push({
        threadArtifactId: collection.threadArtifactId,
        commentId: comment.commentId,
        ...(comment.author?.handle === undefined ? {} : { author: comment.author.handle }),
        text: comment.body,
        relevance: context.relevanceScore,
        queryIntents: context.queryIntents,
        ...(engagement === undefined ? {} : { engagement }),
        limitations: [...context.limitations, ...comment.limitations],
      });
    }
  }
  return evidence;
}

function confidence(input: {
  matched: EvidenceText[];
  directCount: number;
  ambiguityCount: number;
  missionRelevance: number;
}): number {
  const threads = new Set(input.matched.map((item) => item.threadArtifactId));
  const authors = new Set(
    input.matched
      .map((item) => item.author)
      .filter((value): value is string => value !== undefined),
  );
  let score = 0.35;
  if (input.directCount > 0) score += 0.15;
  score += Math.min(0.15, input.missionRelevance * 0.15);
  if (threads.size >= 2) score += 0.1;
  if (threads.size >= 3) score += 0.05;
  score += Math.min(0.05, Math.max(0, authors.size - 1) * 0.025);
  if (
    input.matched.some(
      (item) => item.engagement?.upvotes !== undefined || item.engagement?.comments !== undefined,
    )
  )
    score += 0.05;
  if (threads.size === 1 && input.matched.length === 1 && input.matched[0]?.commentId !== undefined)
    score -= 0.15;
  score -= Math.min(0.15, input.ambiguityCount * 0.075);
  return Math.max(0, Math.min(1, Number(score.toFixed(6))));
}

export function analyzeCommunitySignals(input: {
  request: DiscoveryRequestV1;
  plan: CommunitySourcePlanArtifactV1;
  threadManifestArtifactId: string;
  commentCollectionManifestArtifactId: string;
  threads: ThreadArtifactV1[];
  threadContext: CommunityThreadContextArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
}): CommunitySignalsArtifactV1 {
  const concepts = missionConcepts(input.request);
  const allEvidence = supportingEvidence({
    threads: input.threads,
    threadContext: input.threadContext,
    commentCollections: input.commentCollections,
  });
  const signals = RULES.flatMap((rule) => {
    const matched: EvidenceText[] = [];
    let directCount = 0;
    let ambiguityCount = 0;
    const matchedConcepts = new Set<string>();
    let missionScore = 0;
    for (const item of allEvidence) {
      const mission = missionMatch(concepts, item.text);
      const result = matchesRule(rule, item.text, item.relevance, item.queryIntents);
      if (!result.matched) continue;
      if (
        mission.score <= 0 &&
        item.relevance <= 0 &&
        !item.queryIntents.some((intent) =>
          [
            "switching",
            "pain",
            "alternatives",
            "workflow_friction",
            "implementation",
            "pricing",
            "support",
            "feature_demand",
            "recommendation",
          ].includes(intent),
        )
      )
        continue;
      matched.push(item);
      directCount += Number(result.direct);
      ambiguityCount += Number(result.ambiguity);
      missionScore = Math.max(missionScore, mission.score, item.relevance);
      for (const concept of mission.matched) matchedConcepts.add(concept);
    }
    if (matched.length === 0) return [];
    const threadIds = [...new Set(matched.map((item) => item.threadArtifactId))].sort();
    const commentIds = [
      ...new Set(
        matched
          .map((item) => item.commentId)
          .filter((value): value is string => value !== undefined),
      ),
    ].sort();
    const authors = new Set(
      matched.map((item) => item.author).filter((value): value is string => value !== undefined),
    );
    const engagementValues = matched
      .map((item) => item.engagement)
      .filter((value): value is NonNullable<EvidenceText["engagement"]> => value !== undefined);
    const knownUpvotes = engagementValues
      .map((item) => item.upvotes)
      .filter((value): value is number => value !== undefined);
    const knownComments = engagementValues
      .map((item) => item.comments)
      .filter((value): value is number => value !== undefined);
    const signalId = deterministicCommunitySignalId({
      requestId: input.plan.requestId,
      type: rule.type,
      ruleId: rule.ruleId,
      supportingThreadArtifactIds: threadIds,
      supportingCommentIds: commentIds,
    });
    const observedFacts = [
      `${String(threadIds.length)} independent Reddit thread${threadIds.length === 1 ? "" : "s"} contained ${rule.type.replaceAll("_", " ")} evidence.`,
      ...(commentIds.length === 0
        ? []
        : [
            `${String(commentIds.length)} bounded public comment${commentIds.length === 1 ? "" : "s"} also supported the signal.`,
          ]),
    ];
    const limitations = [
      "Reddit material is untrusted public evidence and does not establish market-wide demand, purchase intent, budget, or buyer identity.",
      ...(ambiguityCount === 0
        ? []
        : ["Some supporting text was quoted or otherwise ambiguous, so confidence was reduced."]),
    ];
    return [
      {
        signalId,
        type: rule.type,
        ...(matchedConcepts.size === 0 ? {} : { primaryConcept: [...matchedConcepts][0] }),
        supportingThreadArtifactIds: threadIds,
        supportingCommentIds: commentIds,
        independentThreadCount: threadIds.length,
        independentAuthorCount: authors.size,
        observedFacts,
        inference: rule.inference,
        confidence: confidence({
          matched,
          directCount,
          ambiguityCount,
          missionRelevance: missionScore,
        }),
        ...(engagementValues.length === 0
          ? {}
          : {
              engagementSummary: {
                threadsWithKnownEngagement: new Set(
                  matched
                    .filter((item) => item.engagement !== undefined)
                    .map((item) => item.threadArtifactId),
                ).size,
                ...(knownUpvotes.length === 0
                  ? {}
                  : {
                      maximumKnownUpvotes: Math.max(...knownUpvotes),
                      totalKnownUpvotes: knownUpvotes.reduce((sum, value) => sum + value, 0),
                    }),
                ...(knownComments.length === 0
                  ? {}
                  : {
                      maximumKnownComments: Math.max(...knownComments),
                      totalKnownComments: knownComments.reduce((sum, value) => sum + value, 0),
                    }),
                limitations: [
                  "Raw Reddit engagement is source-native context and is not comparable to future cross-platform metrics.",
                ],
              },
            }),
        missionRelevance: {
          relevant: missionScore >= 0.2,
          score: Math.min(1, missionScore),
          matchedConcepts: [...matchedConcepts].sort(),
        },
        ruleId: rule.ruleId,
        ruleVersion: COMMUNITY_SIGNAL_RULES_VERSION,
        limitations,
      },
    ];
  });

  const counts = (type: CommunitySignalTypeV1) =>
    signals.filter((signal) => signal.type === type).length;
  const uniqueAuthors = new Set([
    ...input.threads.flatMap((thread) =>
      thread.author?.handle === undefined ? [] : [thread.author.handle],
    ),
    ...input.commentCollections.flatMap((collection) =>
      collection.comments.flatMap((comment) =>
        comment.author?.handle === undefined ? [] : [comment.author.handle],
      ),
    ),
  ]);
  const withoutId: Omit<CommunitySignalsArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "community_signals.v1",
    requestId: input.plan.requestId,
    platform: "reddit",
    communitySourcePlanArtifactId: input.plan.artifactId,
    threadManifestArtifactId: input.threadManifestArtifactId,
    commentCollectionManifestArtifactId: input.commentCollectionManifestArtifactId,
    rulesVersion: COMMUNITY_SIGNAL_RULES_VERSION,
    signals: signals.sort(
      (left, right) =>
        right.confidence - left.confidence ||
        left.type.localeCompare(right.type) ||
        left.signalId.localeCompare(right.signalId),
    ),
    summary: {
      threadsAnalyzed: input.threads.length,
      commentsAnalyzed: input.commentCollections.reduce(
        (sum, collection) => sum + collection.comments.length,
        0,
      ),
      uniqueAuthorsObserved: uniqueAuthors.size,
      painSignals: counts("pain"),
      complaintSignals: counts("complaint"),
      workflowFrictionSignals: counts("workflow_friction"),
      switchingSignals: counts("switching_intent"),
      alternativeSearchSignals: counts("alternative_search"),
      recommendationSignals: counts("recommendation_request"),
      competitorDissatisfactionSignals: counts("competitor_dissatisfaction"),
      featureRequestSignals: counts("feature_request"),
      implementationDifficultySignals: counts("implementation_difficulty"),
      pricingConcernSignals: counts("pricing_concern"),
      supportProblemSignals: counts("support_problem"),
      manualWorkaroundSignals: counts("manual_workaround"),
      independentThreadCount: new Set(
        signals.flatMap((signal) => signal.supportingThreadArtifactIds),
      ).size,
    },
    limitations: [
      "Community signals are deterministic lexical inferences from bounded public Reddit material, not scientific market measurements.",
      "Multiple comments in one thread are not treated as independent threads.",
    ],
    warnings: [],
  };
  return CommunitySignalsArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicCommunitySignalsId(withoutId),
  });
}
