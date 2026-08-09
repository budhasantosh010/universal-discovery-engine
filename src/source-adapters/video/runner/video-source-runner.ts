import { deterministicArtifactId } from "../../../extraction/contracts/artifact-identity.js";
import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  TranscriptArtifactV1Schema,
  type TranscriptArtifactV1,
} from "../../contracts/universal.js";
import {
  TranscriptManifestArtifactV1Schema,
  VideoCollectionArtifactV1Schema,
  VideoCommentCollectionArtifactV1Schema,
  VideoCommentManifestArtifactV1Schema,
  VideoSourceRunTelemetryArtifactV1Schema,
  type NormalizedVideoV1,
  type TranscriptManifestArtifactV1,
  type VideoCollectionArtifactV1,
  type VideoCommentCollectionArtifactV1,
  type VideoCommentManifestArtifactV1,
  type VideoSourceRunTelemetryArtifactV1,
} from "../../contracts/video.js";
import {
  deterministicTranscriptManifestId,
  deterministicTranscriptSegmentId,
  deterministicVideoCollectionId,
  deterministicVideoCommentCollectionId,
  deterministicVideoCommentManifestId,
  deterministicVideoTelemetryId,
  videoArtifactDigest,
} from "../../contracts/video-identity.js";
import { validateVideoArtifactSet } from "../../contracts/video-validators.js";
import { analyzeVideoSignals } from "../signals/video-signal-analyzer.js";
import { buildVideoSourcePlan } from "../planning/video-plan.js";
import {
  insideVideoTemporalWindow,
  mergeVideoCandidates,
  normalizeVideoComments,
  normalizeVideoDetail,
  searchCandidates,
  selectSubtitle,
  type YouTubeVideoCandidate,
} from "../youtube/youtube-normalization.js";
import {
  deduplicateAutomaticCaptionCues,
  parseWebVtt,
  vttCueContentHash,
} from "../youtube/vtt-parser.js";
import { YouTubeAdapterError, safeYouTubeFailure } from "../youtube/youtube-error.js";
import {
  YtDlpClient,
  type ExternalBinaryCapabilityV1,
  type YtDlpProcessDependencies,
} from "../youtube/ytdlp-process.js";

export interface VideoSourceRunnerDependencies extends YtDlpProcessDependencies {
  ytDlpClient?: YtDlpClient;
  clock?: () => Date;
}

export interface VideoSourceRunnerResult {
  capability: ExternalBinaryCapabilityV1;
  plan: ReturnType<typeof buildVideoSourcePlan>;
  collection: VideoCollectionArtifactV1;
  transcriptManifest: TranscriptManifestArtifactV1;
  transcripts: TranscriptArtifactV1[];
  commentManifest: VideoCommentManifestArtifactV1;
  commentCollections: VideoCommentCollectionArtifactV1[];
  signals: ReturnType<typeof analyzeVideoSignals>;
  telemetry: VideoSourceRunTelemetryArtifactV1;
}

type Counters = {
  searchProcessStarts: number;
  metadataProcessStarts: number;
  subtitleAttempts: number;
  humanTranscripts: number;
  automaticTranscripts: number;
  noTranscriptVideos: number;
  commentAttempts: number;
  commentsAccepted: number;
  timeouts: number;
  rateLimits: number;
  challenges: number;
  processFailures: number;
};

function recordFailure(counters: Counters, error: unknown): void {
  const code = error instanceof YouTubeAdapterError ? error.code : "";
  counters.processFailures += 1;
  if (code.includes("TIMEOUT")) counters.timeouts += 1;
  if (code === "YOUTUBE_RATE_LIMITED") counters.rateLimits += 1;
  if (code === "YOUTUBE_CHALLENGE_DETECTED") counters.challenges += 1;
}

function transcriptAllowed(video: NormalizedVideoV1): boolean {
  return (
    video.availability === "public" &&
    !video.ageRestricted &&
    video.liveStatus !== "is_live" &&
    video.liveStatus !== "is_upcoming"
  );
}

function truncateTranscript(input: {
  video: NormalizedVideoV1;
  subtitleSource: "human" | "automatic";
  language: string;
  vtt: string;
  maximumCharacters: number;
  maximumSegments: number;
}): {
  artifact: TranscriptArtifactV1;
  characterCount: number;
  truncated: boolean;
  durationCoverage?: number;
} {
  const parsed = parseWebVtt(input.vtt);
  const cues =
    input.subtitleSource === "automatic" ? deduplicateAutomaticCaptionCues(parsed) : parsed;
  const segments: TranscriptArtifactV1["segments"] = [];
  let characterCount = 0;
  let truncated = false;
  for (const cue of cues) {
    const nextCharacters = characterCount + cue.text.length;
    if (segments.length >= input.maximumSegments || nextCharacters > input.maximumCharacters) {
      truncated = true;
      break;
    }
    const sequence = segments.length;
    segments.push({
      segmentId: deterministicTranscriptSegmentId({
        videoId: input.video.videoId,
        sequence,
        startSeconds: cue.startSeconds,
        endSeconds: cue.endSeconds,
        text: cue.text,
      }),
      sequence,
      startSeconds: cue.startSeconds,
      endSeconds: cue.endSeconds,
      ...(cue.speaker === undefined ? {} : { speaker: cue.speaker.slice(0, 500) }),
      text: cue.text,
      contentHash: vttCueContentHash(cue.text),
    });
    characterCount = nextCharacters;
  }
  if (segments.length === 0) {
    throw new YouTubeAdapterError(
      "YOUTUBE_TRANSCRIPT_INVALID",
      "The subtitle file contained no usable timestamped transcript segments.",
    );
  }
  const lastEnd = segments.at(-1)?.endSeconds;
  const transcriptDuration =
    input.video.durationSeconds !== undefined &&
    lastEnd !== undefined &&
    lastEnd <= input.video.durationSeconds
      ? input.video.durationSeconds
      : undefined;
  const withoutId: Omit<TranscriptArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "transcript.v1",
    requestId: "__REQUEST_ID__",
    sourceAdapterId: "youtube_transcript_ytdlp",
    sourceNativeId: input.video.videoId,
    mediaUrl: input.video.url,
    title: input.video.title,
    language: input.language,
    autoGenerated: input.subtitleSource === "automatic",
    ...(transcriptDuration === undefined ? {} : { durationSeconds: transcriptDuration }),
    segments,
    trustClassification: "untrusted_public_content",
    limitations: [
      input.subtitleSource === "automatic"
        ? "Transcript was produced from public automatic captions and may contain transcription errors."
        : "Transcript was produced from public human-provided subtitles.",
      ...(truncated
        ? [
            "Transcript was truncated at a complete segment boundary by the configured safety budget.",
          ]
        : []),
    ],
  };
  const durationCoverage =
    input.video.durationSeconds !== undefined &&
    input.video.durationSeconds > 0 &&
    lastEnd !== undefined
      ? Math.max(0, Math.min(1, lastEnd / input.video.durationSeconds))
      : undefined;
  // The caller replaces requestId before deterministic identity is computed.
  return {
    artifact: withoutId as TranscriptArtifactV1,
    characterCount,
    truncated,
    ...(durationCoverage === undefined ? {} : { durationCoverage }),
  };
}

function withRequestAndId(
  transcript: TranscriptArtifactV1,
  requestId: string,
): TranscriptArtifactV1 {
  const withoutId: Omit<TranscriptArtifactV1, "artifactId"> = {
    ...transcript,
    requestId,
  };
  delete (withoutId as Partial<TranscriptArtifactV1>).artifactId;
  return TranscriptArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicArtifactId(requestId, "transcript.v1", withoutId),
  });
}

export async function runSelectedVideoSourceAdapters(input: {
  request: DiscoveryRequestV1;
  sourceConfiguration: SourceAdapterConfiguration;
  dependencies?: VideoSourceRunnerDependencies;
  signal?: AbortSignal;
}): Promise<VideoSourceRunnerResult> {
  if (
    input.sourceConfiguration.mode !== "selected_sources" ||
    !input.sourceConfiguration.sourceFamilies.includes("video") ||
    !input.sourceConfiguration.youtube.enabled
  ) {
    throw new Error("Video source runner requires selected_sources with the enabled video family.");
  }
  const requestId = input.request.requestId ?? "request";
  const nowDate = input.dependencies?.clock?.() ?? new Date();
  const observedAt = nowDate.toISOString();
  const client =
    input.dependencies?.ytDlpClient ??
    new YtDlpClient(input.sourceConfiguration, input.dependencies);
  const capability = await client.assertCompatible(input.signal);
  const plan = buildVideoSourcePlan({
    request: input.request,
    configuration: input.sourceConfiguration,
    now: nowDate,
  });
  const counters: Counters = {
    searchProcessStarts: 0,
    metadataProcessStarts: 0,
    subtitleAttempts: 0,
    humanTranscripts: 0,
    automaticTranscripts: 0,
    noTranscriptVideos: 0,
    commentAttempts: 0,
    commentsAccepted: 0,
    timeouts: 0,
    rateLimits: 0,
    challenges: 0,
    processFailures: 0,
  };
  const warnings: string[] = [];
  const allCandidates: YouTubeVideoCandidate[] = [];
  for (const query of plan.queries.filter((entry) => entry.selected)) {
    counters.searchProcessStarts += 1;
    try {
      const raw = await client.search(query.query, plan.policy.maximumSearchResults, input.signal);
      allCandidates.push(
        ...searchCandidates({ request: input.request, query, raw, observedAt, now: nowDate }),
      );
    } catch (error) {
      recordFailure(counters, error);
      const safe = safeYouTubeFailure(error);
      warnings.push(`${safe.code}: ${safe.message}`);
    }
  }
  if (allCandidates.length === 0) {
    throw new YouTubeAdapterError(
      "YOUTUBE_ALL_PUBLIC_ROUTES_FAILED",
      "No YouTube search candidate was available through the approved public route.",
    );
  }
  const merged = mergeVideoCandidates(allCandidates);
  const rankedCandidates = [...merged.candidates].sort(
    (left, right) =>
      right.localScore - left.localScore || left.videoId.localeCompare(right.videoId),
  );
  const detailIds = new Set(
    rankedCandidates
      .slice(0, plan.policy.maximumMetadataDetails)
      .map((candidate) => candidate.videoId),
  );
  const videos: NormalizedVideoV1[] = [];
  let metadataDetailsFetched = 0;
  for (const candidate of rankedCandidates) {
    let raw = candidate.raw;
    let detailSucceeded = false;
    if (detailIds.has(candidate.videoId)) {
      counters.metadataProcessStarts += 1;
      try {
        raw = await client.metadata(candidate.videoId, input.signal);
        detailSucceeded = true;
        metadataDetailsFetched += 1;
      } catch (error) {
        recordFailure(counters, error);
        const safe = safeYouTubeFailure(error);
        warnings.push(`${candidate.videoId}: ${safe.code}: ${safe.message}`);
      }
    }
    try {
      const normalized = normalizeVideoDetail({
        request: input.request,
        candidate,
        raw,
        observedAt,
        now: nowDate,
        maximumDescriptionCharacters:
          input.sourceConfiguration.youtube.maximumDescriptionCharacters,
      });
      if (!detailSucceeded && detailIds.has(candidate.videoId)) {
        normalized.limitations.push(
          "Detailed metadata retrieval failed; only public search metadata was retained and drill is disabled unless public detail metadata proved availability.",
        );
        normalized.availability = "unknown";
      }
      if (insideVideoTemporalWindow(normalized, plan.temporalWindow.from, plan.temporalWindow.to))
        videos.push(normalized);
    } catch (error) {
      warnings.push(
        `${candidate.videoId}: metadata normalization failed: ${error instanceof Error ? error.message.slice(0, 300) : "unknown error"}`,
      );
    }
  }
  if (videos.length === 0)
    throw new YouTubeAdapterError(
      "YOUTUBE_NO_TEMPORAL_RESULTS",
      "YouTube candidates were found, but none survived metadata validation and temporal filtering.",
    );
  videos.sort(
    (left, right) =>
      right.localScore - left.localScore || left.videoId.localeCompare(right.videoId),
  );
  const transcriptTargets = videos
    .filter(transcriptAllowed)
    .slice(0, plan.policy.maximumTranscriptDrill);
  for (const video of transcriptTargets) video.selectedForTranscript = true;
  const commentTargets = input.sourceConfiguration.youtube.commentsEnabled
    ? videos.filter(transcriptAllowed).slice(0, plan.policy.maximumCommentVideos)
    : [];
  for (const video of commentTargets) video.selectedForComments = true;

  const collectionWithoutId: Omit<VideoCollectionArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "video_collection.v1",
    requestId,
    videoSourcePlanArtifactId: plan.artifactId,
    videos,
    summary: {
      searchCandidates: allCandidates.length,
      videosAccepted: videos.length,
      duplicatesRemoved: merged.duplicatesRemoved,
      metadataDetailsFetched,
      videosWithHumanSubtitles: videos.filter((video) =>
        video.subtitles.some((subtitle) => subtitle.source === "human"),
      ).length,
      videosWithAutomaticCaptions: videos.filter((video) =>
        video.subtitles.some((subtitle) => subtitle.source === "automatic"),
      ).length,
      videosWithKnownViews: videos.filter((video) => video.engagement?.views !== undefined).length,
      videosWithKnownLikes: videos.filter((video) => video.engagement?.likes !== undefined).length,
    },
    warnings,
    limitations: [
      "View, like, and comment counters are bounded relevance inputs only; popularity alone cannot make an unrelated video mission-relevant.",
    ],
  };
  const collection = VideoCollectionArtifactV1Schema.parse({
    ...collectionWithoutId,
    artifactId: deterministicVideoCollectionId(collectionWithoutId),
  });

  const transcripts: TranscriptArtifactV1[] = [];
  const transcriptEntries: TranscriptManifestArtifactV1["entries"] = [];
  for (const video of transcriptTargets) {
    const subtitle = selectSubtitle(video, input.sourceConfiguration.youtube.subtitleLanguages);
    if (subtitle === undefined) {
      counters.noTranscriptVideos += 1;
      continue;
    }
    counters.subtitleAttempts += 1;
    try {
      const downloaded = await client.subtitle({
        videoId: video.videoId,
        language: subtitle.language,
        automatic: subtitle.source === "automatic",
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
      const parsed = truncateTranscript({
        video,
        subtitleSource: subtitle.source,
        language: subtitle.language,
        vtt: downloaded.vtt,
        maximumCharacters: input.sourceConfiguration.youtube.maximumTranscriptCharacters,
        maximumSegments: input.sourceConfiguration.youtube.maximumTranscriptSegments,
      });
      const artifact = withRequestAndId(parsed.artifact, requestId);
      transcripts.push(artifact);
      video.transcriptArtifactId = artifact.artifactId;
      if (subtitle.source === "human") counters.humanTranscripts += 1;
      else counters.automaticTranscripts += 1;
      transcriptEntries.push({
        videoId: video.videoId,
        transcriptArtifactId: artifact.artifactId,
        contentDigest: videoArtifactDigest(artifact),
        relativeArtifactPath: `video/transcripts/${artifact.artifactId}.transcript.v1.json`,
        subtitleSource: subtitle.source,
        language: subtitle.language,
        segmentCount: artifact.segments.length,
        characterCount: parsed.characterCount,
        ...(parsed.durationCoverage === undefined
          ? {}
          : { durationCoverage: parsed.durationCoverage }),
        truncated: parsed.truncated,
        limitations: artifact.limitations,
      });
    } catch (error) {
      counters.noTranscriptVideos += 1;
      recordFailure(counters, error);
      const safe = safeYouTubeFailure(error);
      warnings.push(`${video.videoId}: ${safe.code}: ${safe.message}`);
    }
  }
  const transcriptManifestWithoutId: Omit<TranscriptManifestArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "transcript_manifest.v1",
    requestId,
    videoCollectionArtifactId: collection.artifactId,
    entries: transcriptEntries,
    summary: {
      transcripts: transcripts.length,
      human: counters.humanTranscripts,
      automatic: counters.automaticTranscripts,
      unavailable: counters.noTranscriptVideos,
    },
    limitations: [
      "Automatic captions are kept distinct from human subtitles and are never silently translated.",
    ],
  };
  const transcriptManifest = TranscriptManifestArtifactV1Schema.parse({
    ...transcriptManifestWithoutId,
    artifactId: deterministicTranscriptManifestId(transcriptManifestWithoutId),
  });

  const commentCollections: VideoCommentCollectionArtifactV1[] = [];
  const commentEntries: VideoCommentManifestArtifactV1["entries"] = [];
  let remainingComments = input.sourceConfiguration.youtube.maximumCommentsTotal;
  for (const video of commentTargets) {
    if (remainingComments <= 0) break;
    const maximum = Math.min(plan.policy.maximumCommentsPerVideo, remainingComments);
    if (maximum <= 0) break;
    counters.commentAttempts += 1;
    try {
      const raw = await client.comments(video.videoId, maximum, input.signal);
      const comments = normalizeVideoComments({ videoId: video.videoId, raw, maximum });
      remainingComments -= comments.length;
      counters.commentsAccepted += comments.length;
      const withoutId: Omit<VideoCommentCollectionArtifactV1, "artifactId"> = {
        schemaVersion: "1.0",
        artifactKind: "video_comment_collection.v1",
        requestId,
        videoId: video.videoId,
        videoUrl: video.url,
        comments,
        summary: {
          commentsCollected: comments.length,
          truncated: comments.length >= maximum,
        },
        limitations: [
          "Only a bounded public comment sample is retained; it is not representative of all viewers.",
        ],
      };
      const artifact = VideoCommentCollectionArtifactV1Schema.parse({
        ...withoutId,
        artifactId: deterministicVideoCommentCollectionId(withoutId),
      });
      commentCollections.push(artifact);
      commentEntries.push({
        videoId: video.videoId,
        commentCollectionArtifactId: artifact.artifactId,
        contentDigest: videoArtifactDigest(artifact),
        relativeArtifactPath: `video/comments/${artifact.artifactId}.video_comment_collection.v1.json`,
        commentsCollected: comments.length,
        truncated: artifact.summary.truncated,
      });
    } catch (error) {
      recordFailure(counters, error);
      const safe = safeYouTubeFailure(error);
      warnings.push(`${video.videoId}: ${safe.code}: ${safe.message}`);
    }
  }
  const commentManifestWithoutId: Omit<VideoCommentManifestArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "video_comment_manifest.v1",
    requestId,
    videoCollectionArtifactId: collection.artifactId,
    entries: commentEntries,
    summary: {
      videosAttempted: counters.commentAttempts,
      videosWithComments: commentCollections.filter((entry) => entry.comments.length > 0).length,
      commentsCollected: counters.commentsAccepted,
    },
    limitations: [
      "Comment collection is secondary evidence and is bounded independently from transcript drill.",
    ],
  };
  const commentManifest = VideoCommentManifestArtifactV1Schema.parse({
    ...commentManifestWithoutId,
    artifactId: deterministicVideoCommentManifestId(commentManifestWithoutId),
  });

  const signals = analyzeVideoSignals({
    request: input.request,
    collection,
    transcripts,
    comments: commentCollections,
    transcriptManifestArtifactId: transcriptManifest.artifactId,
    commentManifestArtifactId: commentManifest.artifactId,
  });
  const telemetryWithoutId: Omit<VideoSourceRunTelemetryArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "video_source_run_telemetry.v1",
    requestId,
    observedAt,
    ...(capability.version === undefined ? {} : { ytDlpVersion: capability.version }),
    queries: plan.summary.queriesSelected,
    searchProcessStarts: counters.searchProcessStarts,
    metadataProcessStarts: counters.metadataProcessStarts,
    subtitleAttempts: counters.subtitleAttempts,
    humanTranscripts: counters.humanTranscripts,
    automaticTranscripts: counters.automaticTranscripts,
    noTranscriptVideos: counters.noTranscriptVideos,
    commentAttempts: counters.commentAttempts,
    commentsAccepted: counters.commentsAccepted,
    timeouts: counters.timeouts,
    rateLimits: counters.rateLimits,
    challenges: counters.challenges,
    signals: signals.signals.length,
    processFailures: counters.processFailures,
    paidRequests: 0,
    paidCredits: 0,
    limitations: [
      "Telemetry stores counts and provider state only; transcript/comment bodies and local binary paths are not persisted.",
    ],
  };
  const telemetry = VideoSourceRunTelemetryArtifactV1Schema.parse({
    ...telemetryWithoutId,
    artifactId: deterministicVideoTelemetryId(telemetryWithoutId),
  });
  validateVideoArtifactSet({
    requestId,
    plan,
    collection,
    transcriptManifest,
    transcripts,
    commentManifest,
    commentCollections,
    signals,
    telemetry,
  });
  return {
    capability,
    plan,
    collection,
    transcriptManifest,
    transcripts,
    commentManifest,
    commentCollections,
    signals,
    telemetry,
  };
}
