import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { TranscriptArtifactV1 } from "../../contracts/universal.js";
import {
  VideoSignalsArtifactV1Schema,
  type NormalizedVideoV1,
  type VideoCommentCollectionArtifactV1,
  type VideoSignalTypeV1,
  type VideoSignalsArtifactV1,
} from "../../contracts/video.js";
import {
  deterministicVideoSignalId,
  deterministicVideoSignalsId,
} from "../../contracts/video-identity.js";

export const VIDEO_SIGNAL_RULE_VERSION = "c1-j4.video-signals.v1";

type Rule = { type: VideoSignalTypeV1; id: string; pattern: RegExp; inference: string };
const RULES: Rule[] = [
  {
    type: "pain",
    id: "video.pain.lexical",
    pattern: /\b(frustrat|painful|pain point|hate|problem|broken|nightmare)\w*/iu,
    inference: "Public video evidence describes a possible pain point relevant to the mission.",
  },
  {
    type: "complaint",
    id: "video.complaint.lexical",
    pattern: /\b(complain|terrible|awful|doesn.?t work|unusable|buggy)\w*/iu,
    inference: "Public video evidence contains a possible complaint.",
  },
  {
    type: "workflow_friction",
    id: "video.workflow.lexical",
    pattern:
      /\b(manual|copy.?paste|spreadsheet|workaround|repetitive|takes hours|slow workflow)\b/iu,
    inference: "Public video evidence describes possible workflow friction.",
  },
  {
    type: "switching_intent",
    id: "video.switching.lexical",
    pattern: /\b(switch(?:ing|ed)? (?:from|away)|leav(?:e|ing)|replace(?:d|ment)?|moving away)\b/iu,
    inference: "Public video evidence describes possible switching behavior or intent.",
  },
  {
    type: "alternative_search",
    id: "video.alternative.lexical",
    pattern: /\b(alternative|competitor|replacement|instead of)\b/iu,
    inference: "Public video evidence discusses possible alternatives.",
  },
  {
    type: "comparison",
    id: "video.comparison.lexical",
    pattern: /\b(compare|comparison|versus|\bvs\.?\b|better than|worse than)\b/iu,
    inference: "Public video evidence contains a comparison.",
  },
  {
    type: "recommendation",
    id: "video.recommendation.lexical",
    pattern: /\b(recommend|best tool|best option|I use|we use)\b/iu,
    inference: "Public video evidence contains a possible recommendation.",
  },
  {
    type: "implementation_difficulty",
    id: "video.implementation.lexical",
    pattern:
      /\b(hard to (?:set up|implement|configure)|difficult implementation|setup (?:problem|issue)|integration (?:problem|issue)|complex setup)\b/iu,
    inference: "Public video evidence describes possible implementation difficulty.",
  },
  {
    type: "pricing_concern",
    id: "video.pricing.lexical",
    pattern:
      /\b(expensive|overpriced|price increase|costs too much|pricing problem|too costly)\b/iu,
    inference: "Public video evidence describes a possible pricing concern.",
  },
  {
    type: "support_problem",
    id: "video.support.lexical",
    pattern:
      /\b(support (?:problem|issue|slow|bad)|customer service (?:problem|bad)|ticket (?:ignored|unanswered))\b/iu,
    inference: "Public video evidence describes a possible support problem.",
  },
  {
    type: "feature_demand",
    id: "video.feature.lexical",
    pattern:
      /\b(wish (?:it|they) had|missing feature|needs? (?:a|the) feature|feature request|should add)\b/iu,
    inference: "Public video evidence describes possible feature demand.",
  },
  {
    type: "migration_signal",
    id: "video.migration.lexical",
    pattern: /\b(migrat(?:e|ed|ing|ion)|move(?:d|ing)? (?:from|to)|data migration)\b/iu,
    inference: "Public video evidence describes a possible migration signal.",
  },
  {
    type: "technology_adoption_possible",
    id: "video.adoption.lexical",
    pattern: /\b(adopt(?:ed|ing|ion)|roll(?:ed|ing)? out|deployed|started using|implemented)\b/iu,
    inference: "Public video evidence may indicate technology adoption.",
  },
  {
    type: "case_study_result",
    id: "video.case.lexical",
    pattern: /\b(case study|result(?:ed)? in|reduced by|increased by|saved \d+|improved by)\b/iu,
    inference:
      "Public video evidence reports a possible case-study outcome; causality is not established.",
  },
];

function missionTokens(request: DiscoveryRequestV1): string[] {
  return [
    ...new Set(
      [
        request.description,
        request.subject.name,
        request.subject.description,
        ...(request.buyerHypotheses ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? [],
    ),
  ].slice(0, 50);
}

function relevance(text: string, concepts: string[]): { score: number; matched: string[] } {
  const normalized = text.toLowerCase();
  const matched = concepts.filter((concept) => normalized.includes(concept)).slice(0, 20);
  return {
    score:
      concepts.length === 0
        ? 0.5
        : Math.min(1, matched.length / Math.max(2, Math.min(8, concepts.length))),
    matched,
  };
}

export function analyzeVideoSignals(input: {
  request: DiscoveryRequestV1;
  collection: { artifactId: string; videos: NormalizedVideoV1[] };
  transcripts: TranscriptArtifactV1[];
  comments: VideoCommentCollectionArtifactV1[];
  transcriptManifestArtifactId?: string;
  commentManifestArtifactId?: string;
}): VideoSignalsArtifactV1 {
  const concepts = missionTokens(input.request);
  const channelByVideo = new Map(
    input.collection.videos.map((video) => [
      video.videoId,
      video.channel?.channelId ?? video.channel?.name ?? video.videoId,
    ]),
  );
  const evidence = [
    ...input.transcripts.flatMap((transcript) =>
      transcript.segments.map((segment) => ({
        videoId: transcript.sourceNativeId ?? "",
        segmentId: segment.segmentId,
        text: segment.text,
        automatic: transcript.autoGenerated === true,
      })),
    ),
    ...input.comments.flatMap((collection) =>
      collection.comments.map((comment) => ({
        videoId: collection.videoId,
        commentId: comment.commentId,
        text: comment.body,
        automatic: false,
      })),
    ),
  ].filter((entry) => entry.videoId.length > 0);
  const signals = RULES.flatMap((rule) => {
    const support = evidence.filter((entry) => rule.pattern.test(entry.text));
    if (support.length === 0) return [];
    const videoIds = [...new Set(support.map((entry) => entry.videoId))];
    const segmentIds = support.flatMap((entry) => ("segmentId" in entry ? [entry.segmentId] : []));
    const commentIds = support.flatMap((entry) => ("commentId" in entry ? [entry.commentId] : []));
    const channels = new Set(videoIds.map((videoId) => channelByVideo.get(videoId) ?? videoId));
    const combined = support.map((entry) => entry.text).join(" ");
    const mission = relevance(combined, concepts);
    if (mission.score < 0.08) return [];
    const automaticPenalty = support.some((entry) => entry.automatic) ? 0.08 : 0;
    const independence = Math.min(
      0.2,
      (videoIds.length - 1) * 0.08 + Math.max(0, channels.size - 1) * 0.04,
    );
    const corroboration = commentIds.length > 0 && segmentIds.length > 0 ? 0.06 : 0;
    const confidence = Math.max(
      0.25,
      Math.min(0.9, 0.48 + mission.score * 0.22 + independence + corroboration - automaticPenalty),
    );
    const signalId = deterministicVideoSignalId({
      requestId: input.request.requestId ?? "request",
      type: rule.type,
      ruleId: rule.id,
      videoIds,
      segmentIds,
      commentIds,
    });
    return [
      {
        signalId,
        type: rule.type,
        supportingVideoIds: videoIds,
        supportingTranscriptSegmentIds: [...new Set(segmentIds)],
        supportingCommentIds: [...new Set(commentIds)],
        independentVideoCount: videoIds.length,
        independentChannelCount: channels.size,
        observedFacts: support.slice(0, 6).map((entry) => entry.text.slice(0, 500)),
        inference: rule.inference,
        confidence,
        missionRelevance: {
          relevant: mission.score >= 0.08,
          score: mission.score,
          matchedConcepts: mission.matched,
        },
        ruleId: rule.id,
        ruleVersion: VIDEO_SIGNAL_RULE_VERSION,
        limitations: [
          "Video/transcript/comment evidence is untrusted public content and does not establish buyer identity, budget, purchase authority, or representative market demand.",
          ...(support.some((entry) => entry.automatic)
            ? [
                "At least one supporting transcript segment came from automatic captions and may contain transcription errors.",
              ]
            : []),
        ],
      },
    ];
  });
  const withoutId: Omit<VideoSignalsArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "video_signals.v1",
    requestId: input.request.requestId ?? "request",
    videoCollectionArtifactId: input.collection.artifactId,
    ...(input.transcriptManifestArtifactId === undefined
      ? {}
      : { transcriptManifestArtifactId: input.transcriptManifestArtifactId }),
    ...(input.commentManifestArtifactId === undefined
      ? {}
      : { videoCommentManifestArtifactId: input.commentManifestArtifactId }),
    rulesVersion: VIDEO_SIGNAL_RULE_VERSION,
    signals,
    summary: {
      videosAnalyzed: input.collection.videos.length,
      transcriptsAnalyzed: input.transcripts.length,
      commentsAnalyzed: input.comments.reduce(
        (sum, collection) => sum + collection.comments.length,
        0,
      ),
      signalsGenerated: signals.length,
    },
    warnings: [],
    limitations: [
      "Signals are cautious deterministic lexical observations; they are not cross-source fused hypotheses.",
    ],
  };
  return VideoSignalsArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicVideoSignalsId(withoutId),
  });
}
