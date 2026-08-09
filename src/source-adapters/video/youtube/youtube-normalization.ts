import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type {
  VideoQueryV1,
  NormalizedVideoV1,
  SubtitleAvailabilityV1,
  VideoProvenanceV1,
  VideoCommentV1,
} from "../../contracts/video.js";
import { deterministicVideoCommentId } from "../../contracts/video-identity.js";
import { canonicalYouTubeVideoUrl } from "./ytdlp-process.js";

export interface YouTubeVideoCandidate {
  videoId: string;
  title: string;
  channelName?: string;
  channelId?: string;
  durationSeconds?: number;
  uploadDate?: string;
  queryIds: string[];
  queryIntents: VideoQueryV1["intent"][];
  provenance: VideoProvenanceV1[];
  relevance: number;
  localScore: number;
  raw: Record<string, unknown>;
}

function withoutUnsafeControls(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        codePoint === 0x09 ||
        codePoint === 0x0a ||
        codePoint === 0x0d ||
        (codePoint >= 0x20 && codePoint !== 0x7f)
      );
    })
    .join("");
}

function text(value: unknown, maximum = 10_000): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = withoutUnsafeControls(value.normalize("NFKC")).replace(/\r\n?/gu, "\n").trim();
  return normalized.length === 0 ? undefined : normalized.slice(0, maximum);
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function integer(value: unknown): number | undefined {
  const parsed = number(value);
  return parsed === undefined ? undefined : Math.floor(parsed);
}

function strings(value: unknown, maximumItems: number, maximumLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map((entry) => text(entry, maximumLength))
        .filter((entry): entry is string => entry !== undefined),
    ),
  ].slice(0, maximumItems);
}

export function youtubeIsoDate(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value))
    return new Date(value * 1000).toISOString();
  if (typeof value !== "string") return undefined;
  if (/^\d{8}$/u.test(value)) {
    const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00:00.000Z`;
    return Number.isNaN(Date.parse(iso)) ? undefined : iso;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function tokens(value: string): Set<string> {
  return new Set(value.toLowerCase().match(/[a-z0-9][a-z0-9+._-]{1,}/gu) ?? []);
}

function missionTokens(request: DiscoveryRequestV1): Set<string> {
  return tokens(
    [
      request.description,
      request.subject.name,
      request.subject.description,
      ...(request.buyerHypotheses ?? []),
    ]
      .filter(Boolean)
      .join(" "),
  );
}

function relevanceFor(
  request: DiscoveryRequestV1,
  title: string,
  channelName?: string,
  description?: string,
): number {
  const mission = missionTokens(request);
  if (mission.size === 0) return 0.5;
  const candidate = tokens(`${title} ${channelName ?? ""} ${description ?? ""}`);
  let matches = 0;
  for (const token of mission) if (candidate.has(token)) matches += 1;
  return Math.max(0, Math.min(1, matches / Math.max(3, Math.min(12, mission.size))));
}

function engagementBonus(raw: Record<string, unknown>): number {
  const views = integer(raw.view_count);
  const likes = integer(raw.like_count);
  const comments = integer(raw.comment_count);
  const bounded =
    (views === undefined ? 0 : Math.min(1, Math.log10(views + 1) / 7)) * 0.08 +
    (likes === undefined ? 0 : Math.min(1, Math.log10(likes + 1) / 5) * 0.04) +
    (comments === undefined ? 0 : Math.min(1, Math.log10(comments + 1) / 4) * 0.03);
  return Math.min(0.15, bounded);
}

function freshness(uploadDate: string | undefined, now: Date): number {
  if (uploadDate === undefined) return 0.2;
  const ageDays = Math.max(0, (now.getTime() - Date.parse(uploadDate)) / 86_400_000);
  return Math.max(0, Math.min(1, 1 - ageDays / 365)) * 0.1;
}

function videoIdFromRaw(raw: Record<string, unknown>): string | undefined {
  const id = text(raw.id, 100);
  if (id !== undefined && /^[A-Za-z0-9_-]{6,32}$/u.test(id)) return id;
  for (const candidate of [raw.webpage_url, raw.url]) {
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(
        candidate.startsWith("http") ? candidate : `https://www.youtube.com/watch?v=${candidate}`,
      );
      const fromQuery = url.searchParams.get("v");
      const fromShort = url.hostname.endsWith("youtu.be")
        ? url.pathname.split("/").filter(Boolean)[0]
        : undefined;
      const value = fromQuery ?? fromShort;
      if (value !== undefined && /^[A-Za-z0-9_-]{6,32}$/u.test(value)) return value;
    } catch {
      /* invalid raw URL ignored */
    }
  }
  return undefined;
}

export function searchCandidates(input: {
  request: DiscoveryRequestV1;
  query: VideoQueryV1;
  raw: Record<string, unknown>;
  observedAt: string;
  now: Date;
}): YouTubeVideoCandidate[] {
  const entries = Array.isArray(input.raw.entries) ? input.raw.entries : [];
  const candidates: YouTubeVideoCandidate[] = [];
  for (const entry of entries) {
    if (entry === null || Array.isArray(entry) || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    const videoId = videoIdFromRaw(raw);
    const title = text(raw.title);
    if (videoId === undefined || title === undefined) continue;
    const channelName = text(raw.channel ?? raw.uploader, 1_000);
    const channelId = text(raw.channel_id, 200);
    const durationSeconds = number(raw.duration);
    const uploadDate = youtubeIsoDate(raw.upload_date ?? raw.timestamp);
    const relevance = relevanceFor(input.request, title, channelName);
    candidates.push({
      videoId,
      title,
      ...(channelName === undefined ? {} : { channelName }),
      ...(channelId === undefined ? {} : { channelId }),
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
      ...(uploadDate === undefined ? {} : { uploadDate }),
      queryIds: [input.query.queryId],
      queryIntents: [input.query.intent],
      provenance: [
        {
          adapterId: "youtube_search_ytdlp",
          method: "youtube_search",
          queryId: input.query.queryId,
          observedAt: input.observedAt,
        },
      ],
      relevance,
      localScore: Math.min(
        1,
        relevance * 0.82 + freshness(uploadDate, input.now) + engagementBonus(raw),
      ),
      raw,
    });
  }
  return candidates;
}

export function mergeVideoCandidates(candidates: YouTubeVideoCandidate[]): {
  candidates: YouTubeVideoCandidate[];
  duplicatesRemoved: number;
} {
  const map = new Map<string, YouTubeVideoCandidate>();
  let duplicatesRemoved = 0;
  for (const candidate of candidates) {
    const existing = map.get(candidate.videoId);
    if (existing === undefined) {
      map.set(candidate.videoId, { ...candidate });
      continue;
    }
    duplicatesRemoved += 1;
    existing.queryIds = [...new Set([...existing.queryIds, ...candidate.queryIds])];
    existing.queryIntents = [...new Set([...existing.queryIntents, ...candidate.queryIntents])];
    existing.provenance = [...existing.provenance, ...candidate.provenance];
    existing.relevance = Math.max(existing.relevance, candidate.relevance);
    existing.localScore = Math.max(existing.localScore, candidate.localScore);
    if (candidate.title.length > existing.title.length) existing.title = candidate.title;
    if (existing.channelName === undefined && candidate.channelName !== undefined)
      existing.channelName = candidate.channelName;
    if (existing.channelId === undefined && candidate.channelId !== undefined)
      existing.channelId = candidate.channelId;
    if (existing.uploadDate === undefined && candidate.uploadDate !== undefined)
      existing.uploadDate = candidate.uploadDate;
    if (existing.durationSeconds === undefined && candidate.durationSeconds !== undefined)
      existing.durationSeconds = candidate.durationSeconds;
  }
  return { candidates: [...map.values()], duplicatesRemoved };
}

function subtitleMap(value: unknown, source: "human" | "automatic"): SubtitleAvailabilityV1[] {
  if (value === null || Array.isArray(value) || typeof value !== "object") return [];
  const result: SubtitleAvailabilityV1[] = [];
  for (const [language, formatsRaw] of Object.entries(value as Record<string, unknown>)) {
    const formats = Array.isArray(formatsRaw)
      ? [
          ...new Set(
            formatsRaw
              .map((format) =>
                format !== null && typeof format === "object"
                  ? text((format as Record<string, unknown>).ext, 50)
                  : undefined,
              )
              .filter((format): format is string => format !== undefined),
          ),
        ]
      : [];
    result.push({ language: language.slice(0, 100), source, formats: formats.slice(0, 30) });
  }
  return result;
}

function liveStatus(value: unknown): NormalizedVideoV1["liveStatus"] {
  return ["not_live", "is_live", "was_live", "is_upcoming"].includes(String(value))
    ? (String(value) as NormalizedVideoV1["liveStatus"])
    : "unknown";
}

function availability(raw: Record<string, unknown>): NormalizedVideoV1["availability"] {
  const value = typeof raw.availability === "string" ? raw.availability.toLowerCase() : "";
  if (["public", "unlisted"].includes(value)) return "public";
  if (value.includes("private")) return "private";
  if (value.includes("premium")) return "premium";
  if (value.includes("subscriber") || value.includes("member")) return "subscriber_only";
  if (value.includes("unavailable")) return "unavailable";
  return "unknown";
}

export function normalizeVideoDetail(input: {
  request: DiscoveryRequestV1;
  candidate: YouTubeVideoCandidate;
  raw: Record<string, unknown>;
  observedAt: string;
  now: Date;
  maximumDescriptionCharacters: number;
}): NormalizedVideoV1 {
  const rawId = videoIdFromRaw(input.raw);
  if (rawId !== undefined && rawId !== input.candidate.videoId)
    throw new Error("YouTube metadata video ID did not match the requested candidate.");
  const title = text(input.raw.title) ?? input.candidate.title;
  const description = text(input.raw.description, input.maximumDescriptionCharacters);
  const channelName =
    text(input.raw.channel ?? input.raw.uploader, 1_000) ?? input.candidate.channelName;
  const channelId = text(input.raw.channel_id, 200) ?? input.candidate.channelId;
  const channelUrl = text(input.raw.channel_url ?? input.raw.uploader_url, 2_000);
  const uploadDate =
    youtubeIsoDate(input.raw.upload_date ?? input.raw.release_date ?? input.raw.timestamp) ??
    input.candidate.uploadDate;
  const relevance = Math.max(
    input.candidate.relevance,
    relevanceFor(input.request, title, channelName, description),
  );
  const subtitles = [
    ...subtitleMap(input.raw.subtitles, "human"),
    ...subtitleMap(input.raw.automatic_captions, "automatic"),
  ];
  const views = integer(input.raw.view_count);
  const likes = integer(input.raw.like_count);
  const comments = integer(input.raw.comment_count);
  const hasEngagement = views !== undefined || likes !== undefined || comments !== undefined;
  const ageLimit = number(input.raw.age_limit) ?? 0;
  const resultAvailability = availability(input.raw);
  const temporalConfidence = uploadDate === undefined ? 0.35 : 1;
  return {
    videoId: input.candidate.videoId,
    sourceNativeId: input.candidate.videoId,
    url: canonicalYouTubeVideoUrl(input.candidate.videoId),
    title,
    ...(description === undefined ? {} : { description }),
    ...(channelName === undefined && channelId === undefined && channelUrl === undefined
      ? {}
      : {
          channel: {
            ...(channelId === undefined ? {} : { channelId }),
            ...(channelName === undefined ? {} : { name: channelName }),
            ...(channelUrl === undefined || !/^https?:\/\//u.test(channelUrl)
              ? {}
              : { url: channelUrl }),
          },
        }),
    ...(uploadDate === undefined ? {} : { uploadDate }),
    ...((number(input.raw.duration) ?? input.candidate.durationSeconds) === undefined
      ? {}
      : { durationSeconds: number(input.raw.duration) ?? input.candidate.durationSeconds }),
    ...(hasEngagement
      ? {
          engagement: {
            observedAt: input.observedAt,
            ...(views === undefined ? {} : { views }),
            ...(likes === undefined ? {} : { likes }),
            ...(comments === undefined ? {} : { comments }),
            confidence: 0.9,
            limitations: [
              "Engagement counters are source snapshots and may be absent or change after collection.",
            ],
          },
        }
      : {}),
    tags: strings(input.raw.tags, 500, 500),
    categories: strings(input.raw.categories, 100, 500),
    liveStatus: liveStatus(input.raw.live_status),
    availability: resultAvailability,
    ageRestricted: ageLimit > 0,
    subtitles,
    relevance,
    temporalConfidence,
    localScore: Math.min(
      1,
      relevance * 0.82 + freshness(uploadDate, input.now) + engagementBonus(input.raw),
    ),
    selectedForTranscript: false,
    selectedForComments: false,
    trustClassification: "untrusted_public_content",
    provenance: [
      ...input.candidate.provenance,
      {
        adapterId: "youtube_video_metadata_ytdlp",
        method: "youtube_metadata",
        observedAt: input.observedAt,
      },
    ],
    limitations: [
      "YouTube metadata is untrusted public content and does not establish buyer identity, purchase intent, budget, or representative market demand.",
      ...(uploadDate === undefined
        ? ["Upload date was unavailable; temporal confidence is reduced."]
        : []),
      ...(resultAvailability !== "public"
        ? [
            "Video metadata indicates restricted or unavailable content; transcript/comment drill is prohibited.",
          ]
        : []),
    ],
  };
}

export function insideVideoTemporalWindow(
  video: NormalizedVideoV1,
  from?: string,
  to?: string,
): boolean {
  if (video.uploadDate === undefined) return true;
  const time = Date.parse(video.uploadDate);
  return (
    (from === undefined || time >= Date.parse(from)) && (to === undefined || time <= Date.parse(to))
  );
}

export function selectSubtitle(
  video: NormalizedVideoV1,
  languages: string[],
): SubtitleAvailabilityV1 | undefined {
  const normalizedLanguages = languages.map((language) => language.toLowerCase());
  const byPriority = (
    source: "human" | "automatic",
    exact: boolean,
  ): SubtitleAvailabilityV1 | undefined => {
    for (const desired of normalizedLanguages) {
      const base = desired.split("-")[0] ?? desired;
      const found = video.subtitles.find(
        (entry) =>
          entry.source === source &&
          (exact
            ? entry.language.toLowerCase() === desired
            : entry.language.toLowerCase().split("-")[0] === base),
      );
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return (
    byPriority("human", true) ??
    byPriority("human", false) ??
    byPriority("automatic", true) ??
    byPriority("automatic", false)
  );
}

export function normalizeVideoComments(input: {
  videoId: string;
  raw: Record<string, unknown>;
  maximum: number;
}): VideoCommentV1[] {
  const rawComments = Array.isArray(input.raw.comments) ? input.raw.comments : [];
  const result: VideoCommentV1[] = [];
  for (const rawComment of rawComments) {
    if (result.length >= input.maximum) break;
    if (rawComment === null || Array.isArray(rawComment) || typeof rawComment !== "object")
      continue;
    const raw = rawComment as Record<string, unknown>;
    const body = text(raw.text ?? raw.comment, 50_000);
    if (body === undefined) continue;
    const sourceNativeId = text(raw.id, 500);
    const parentCommentId = text(raw.parent, 500);
    const authorName = text(raw.author, 500);
    const authorHandle = text(raw.author_id ?? raw.author_handle, 500);
    const commentId = deterministicVideoCommentId({
      videoId: input.videoId,
      ...(sourceNativeId === undefined ? {} : { sourceNativeId }),
      ...(parentCommentId === undefined ? {} : { parentCommentId }),
      body,
    });
    const createdAt = youtubeIsoDate(raw.timestamp ?? raw.time);
    const sourceUrl = text(raw.webpage_url ?? raw.url, 2_000);
    result.push({
      commentId,
      ...(sourceNativeId === undefined ? {} : { sourceNativeId }),
      ...(parentCommentId === undefined ? {} : { parentCommentId }),
      ...(authorName === undefined && authorHandle === undefined
        ? {}
        : {
            author: {
              ...(authorName === undefined ? {} : { displayName: authorName }),
              ...(authorHandle === undefined ? {} : { handle: authorHandle }),
            },
          }),
      body,
      ...(integer(raw.like_count) === undefined ? {} : { likeCount: integer(raw.like_count) }),
      ...(createdAt === undefined ? {} : { createdAt }),
      ...(sourceUrl === undefined || !/^https?:\/\//u.test(sourceUrl) ? {} : { sourceUrl }),
      sequence: result.length,
      trustClassification: "untrusted_public_content",
      limitations: [
        "Public comment author fields are retained only as source attribution and are not identity-enrichment inputs.",
      ],
    });
  }
  return result;
}
