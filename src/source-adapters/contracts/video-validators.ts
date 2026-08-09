import { isIP } from "node:net";
import { canonicalDigest } from "../../extraction/contracts/artifact-identity.js";
import { assertPublicIpAddress } from "../../extraction/security/ip-range-policy.js";
import {
  canonicalizePublicUrl,
  hostnameIsBlocked,
} from "../../extraction/security/url-canonicalizer.js";
import { TranscriptArtifactV1Schema, type TranscriptArtifactV1 } from "./universal.js";
import {
  TranscriptManifestArtifactV1Schema,
  VideoCollectionArtifactV1Schema,
  VideoCommentCollectionArtifactV1Schema,
  VideoCommentManifestArtifactV1Schema,
  VideoSignalsArtifactV1Schema,
  VideoSourcePlanArtifactV1Schema,
  VideoSourceRunTelemetryArtifactV1Schema,
  type TranscriptManifestArtifactV1,
  type VideoCollectionArtifactV1,
  type VideoCommentCollectionArtifactV1,
  type VideoCommentManifestArtifactV1,
  type VideoSignalsArtifactV1,
  type VideoSourcePlanArtifactV1,
  type VideoSourceRunTelemetryArtifactV1,
} from "./video.js";

const FORBIDDEN_KEYS = new Set([
  "cookie",
  "cookies",
  "browserCookie",
  "cookiesFromBrowser",
  "authorization",
  "password",
  "accountToken",
  "proxy",
  "poToken",
  "mediaFile",
  "audioFile",
  "videoFile",
  "downloadedBinary",
]);

export class VideoArtifactValidationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "VideoArtifactValidationError";
  }
}

function scanForbidden(value: unknown, path: string[] = []): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanForbidden(entry, [...path, String(index)]));
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key))
      throw new VideoArtifactValidationError(
        "VIDEO_FORBIDDEN_FIELD",
        `Forbidden field ${[...path, key].join(".")} was present.`,
      );
    scanForbidden(child, [...path, key]);
  }
}

function assertYoutubeUrl(value: string): void {
  let canonical: string;
  try {
    canonical = canonicalizePublicUrl(value);
  } catch {
    throw new VideoArtifactValidationError(
      "VIDEO_URL_INVALID",
      "Video artifact URL was not a safe public URL.",
    );
  }
  const hostname = new URL(canonical).hostname.replace(/^www\./u, "").toLowerCase();
  if (!["youtube.com", "youtu.be", "m.youtube.com", "music.youtube.com"].includes(hostname))
    throw new VideoArtifactValidationError("VIDEO_URL_INVALID", "Video URL host must be YouTube.");
  if (hostnameIsBlocked(hostname))
    throw new VideoArtifactValidationError("VIDEO_URL_INVALID", "Video URL host was blocked.");
  if (isIP(hostname) !== 0) {
    try {
      assertPublicIpAddress(hostname);
    } catch {
      throw new VideoArtifactValidationError(
        "VIDEO_URL_INVALID",
        "Video URL cannot target a private IP.",
      );
    }
  }
}

export interface VideoArtifactSetInput {
  requestId: string;
  plan: unknown;
  collection: unknown;
  transcriptManifest: unknown;
  transcripts: unknown[];
  commentManifest: unknown;
  commentCollections: unknown[];
  signals: unknown;
  telemetry: unknown;
}

export interface ValidatedVideoArtifactSet {
  plan: VideoSourcePlanArtifactV1;
  collection: VideoCollectionArtifactV1;
  transcriptManifest: TranscriptManifestArtifactV1;
  transcripts: TranscriptArtifactV1[];
  commentManifest: VideoCommentManifestArtifactV1;
  commentCollections: VideoCommentCollectionArtifactV1[];
  signals: VideoSignalsArtifactV1;
  telemetry: VideoSourceRunTelemetryArtifactV1;
}

export function validateVideoArtifactSet(input: VideoArtifactSetInput): ValidatedVideoArtifactSet {
  scanForbidden(input);
  const plan = VideoSourcePlanArtifactV1Schema.parse(input.plan);
  const collection = VideoCollectionArtifactV1Schema.parse(input.collection);
  const transcriptManifest = TranscriptManifestArtifactV1Schema.parse(input.transcriptManifest);
  const transcripts = input.transcripts.map((entry) => TranscriptArtifactV1Schema.parse(entry));
  const commentManifest = VideoCommentManifestArtifactV1Schema.parse(input.commentManifest);
  const commentCollections = input.commentCollections.map((entry) =>
    VideoCommentCollectionArtifactV1Schema.parse(entry),
  );
  const signals = VideoSignalsArtifactV1Schema.parse(input.signals);
  const telemetry = VideoSourceRunTelemetryArtifactV1Schema.parse(input.telemetry);
  for (const artifact of [
    plan,
    collection,
    transcriptManifest,
    commentManifest,
    signals,
    telemetry,
  ]) {
    if (artifact.requestId !== input.requestId)
      throw new VideoArtifactValidationError(
        "VIDEO_REQUEST_MISMATCH",
        "Video artifact request IDs must match the run request.",
      );
  }
  if (collection.videoSourcePlanArtifactId !== plan.artifactId)
    throw new VideoArtifactValidationError(
      "VIDEO_LINEAGE_INVALID",
      "Video collection did not reference the selected plan.",
    );
  if (
    transcriptManifest.videoCollectionArtifactId !== collection.artifactId ||
    commentManifest.videoCollectionArtifactId !== collection.artifactId ||
    signals.videoCollectionArtifactId !== collection.artifactId
  )
    throw new VideoArtifactValidationError(
      "VIDEO_LINEAGE_INVALID",
      "Video companion lineage did not match the collection.",
    );
  const byVideo = new Map(collection.videos.map((video) => [video.videoId, video]));
  for (const video of collection.videos) {
    assertYoutubeUrl(video.url);
    if (video.channel?.url !== undefined) assertYoutubeUrl(video.channel.url);
  }
  if (
    transcriptManifest.summary.transcripts !== transcriptManifest.entries.length ||
    transcriptManifest.summary.human !==
      transcriptManifest.entries.filter((entry) => entry.subtitleSource === "human").length ||
    transcriptManifest.summary.automatic !==
      transcriptManifest.entries.filter((entry) => entry.subtitleSource === "automatic").length
  )
    throw new VideoArtifactValidationError(
      "VIDEO_TRANSCRIPT_TOTAL_INVALID",
      "Transcript manifest summary totals did not reconcile.",
    );
  const byTranscript = new Map(
    transcripts.map((transcript) => [transcript.artifactId, transcript]),
  );
  for (const transcript of transcripts) {
    if (transcript.requestId !== input.requestId)
      throw new VideoArtifactValidationError(
        "VIDEO_REQUEST_MISMATCH",
        "Transcript request ID did not match the run request.",
      );
    assertYoutubeUrl(transcript.mediaUrl);
  }
  for (const entry of transcriptManifest.entries) {
    if (!byVideo.has(entry.videoId))
      throw new VideoArtifactValidationError(
        "VIDEO_TRANSCRIPT_ORPHAN",
        "Transcript manifest referenced an unknown video.",
      );
    const transcript = byTranscript.get(entry.transcriptArtifactId);
    if (transcript === undefined)
      throw new VideoArtifactValidationError(
        "VIDEO_TRANSCRIPT_ORPHAN",
        "Transcript manifest referenced a missing transcript.",
      );
    if (transcript.sourceNativeId !== entry.videoId)
      throw new VideoArtifactValidationError(
        "VIDEO_TRANSCRIPT_ORPHAN",
        "Transcript source-native video identity did not match.",
      );
    if (canonicalDigest(transcript) !== entry.contentDigest)
      throw new VideoArtifactValidationError(
        "VIDEO_TRANSCRIPT_DIGEST_INVALID",
        "Transcript manifest digest did not match transcript content.",
      );
    if (transcript.segments.length !== entry.segmentCount)
      throw new VideoArtifactValidationError(
        "VIDEO_TRANSCRIPT_INVALID",
        "Transcript segment count did not reconcile with its manifest.",
      );
  }
  const commentById = new Map(
    commentCollections.map((collectionEntry) => [collectionEntry.artifactId, collectionEntry]),
  );
  let commentsCollected = 0;
  for (const entry of commentManifest.entries) {
    if (!byVideo.has(entry.videoId))
      throw new VideoArtifactValidationError(
        "VIDEO_COMMENT_ORPHAN",
        "Video comment manifest referenced an unknown video.",
      );
    const collectionEntry = commentById.get(entry.commentCollectionArtifactId);
    if (collectionEntry === undefined || collectionEntry.videoId !== entry.videoId)
      throw new VideoArtifactValidationError(
        "VIDEO_COMMENT_ORPHAN",
        "Video comment manifest referenced a missing collection.",
      );
    assertYoutubeUrl(collectionEntry.videoUrl);
    if (canonicalDigest(collectionEntry) !== entry.contentDigest)
      throw new VideoArtifactValidationError(
        "VIDEO_COMMENT_DIGEST_INVALID",
        "Video comment manifest digest did not match collection content.",
      );
    commentsCollected += collectionEntry.comments.length;
  }
  if (
    commentManifest.summary.commentsCollected !== commentsCollected ||
    commentManifest.summary.videosWithComments !==
      commentCollections.filter((entry) => entry.comments.length > 0).length
  )
    throw new VideoArtifactValidationError(
      "VIDEO_COMMENT_TOTAL_INVALID",
      "Video comment totals did not reconcile.",
    );
  if (signals.summary.signalsGenerated !== signals.signals.length)
    throw new VideoArtifactValidationError(
      "VIDEO_SIGNAL_TOTAL_INVALID",
      "Video signal totals did not reconcile.",
    );
  const segmentIds = new Set(
    transcripts.flatMap((transcript) => transcript.segments.map((segment) => segment.segmentId)),
  );
  const commentIds = new Set(
    commentCollections.flatMap((collectionEntry) =>
      collectionEntry.comments.map((comment) => comment.commentId),
    ),
  );
  for (const signal of signals.signals) {
    for (const videoId of signal.supportingVideoIds)
      if (!byVideo.has(videoId))
        throw new VideoArtifactValidationError(
          "VIDEO_SIGNAL_REFERENCE_INVALID",
          "Video signal referenced an unknown video.",
        );
    for (const segmentId of signal.supportingTranscriptSegmentIds)
      if (!segmentIds.has(segmentId))
        throw new VideoArtifactValidationError(
          "VIDEO_SIGNAL_REFERENCE_INVALID",
          "Video signal referenced an unknown transcript segment.",
        );
    for (const commentId of signal.supportingCommentIds)
      if (!commentIds.has(commentId))
        throw new VideoArtifactValidationError(
          "VIDEO_SIGNAL_REFERENCE_INVALID",
          "Video signal referenced an unknown comment.",
        );
  }
  if (
    telemetry.signals !== signals.signals.length ||
    telemetry.commentsAccepted !== commentsCollected
  )
    throw new VideoArtifactValidationError(
      "VIDEO_TELEMETRY_INVALID",
      "Video telemetry totals did not reconcile.",
    );
  return {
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
