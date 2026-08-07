import { parse, type HTMLElement } from "node-html-parser";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { CommunityEngagementObservationV1 } from "../../contracts/community.js";
import type { CommunityHttpClients } from "./reddit-http.js";
import { mapRedditHttpError, RedditAdapterError } from "./reddit-error.js";
import { canonicalRedditCommentUrl, redditPostRef } from "./reddit-url.js";
import type { RedditCommentCandidate, RedditLaneAttempt } from "./types.js";

function attr(node: HTMLElement, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = node.getAttribute(name) ?? node.getAttribute(name.toLowerCase());
    if (value !== undefined && value.trim().length > 0) return value.trim();
  }
  return undefined;
}
function integer(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}
function date(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}
function challenge(html: string): boolean {
  return /captcha|verify you are human|checking your browser|challenge|login to continue|you've been blocked/iu.test(
    html.slice(0, 200_000),
  );
}
function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&#(\d+);/gu, (_match, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&#x([0-9a-f]+);/giu, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    );
}
function normalizeBody(value: string): string {
  return decodeHtmlEntities(value)
    .normalize("NFKC")
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}
function boundedBody(value: string): { body: string; truncated: boolean } {
  if (value.length <= 4_000) return { body: value, truncated: false };
  const prefix = value.slice(0, 4_000);
  const cut = Math.max(
    prefix.lastIndexOf("\n\n"),
    prefix.lastIndexOf(". "),
    prefix.lastIndexOf("! "),
    prefix.lastIndexOf("? "),
  );
  return { body: prefix.slice(0, cut >= 2_000 ? cut + 1 : 4_000).trim(), truncated: true };
}
function stripThing(value: string | undefined): string | undefined {
  return value?.replace(/^t1_/iu, "");
}

export function parseShredditComments(input: {
  html: string;
  maximumComments: number;
  maximumBytes: number;
}): { comments: RedditCommentCandidate[]; totalComments?: number } {
  if (new TextEncoder().encode(input.html).byteLength > input.maximumBytes)
    throw new RedditAdapterError(
      "REDDIT_COMMENT_RESPONSE_TOO_LARGE",
      "Reddit comments exceeded the configured response limit.",
    );
  if (challenge(input.html))
    throw new RedditAdapterError(
      "REDDIT_COMMENT_CHALLENGE_DETECTED",
      "Reddit returned a comment challenge/interstitial page.",
      "challenge_detected",
    );
  let root: ReturnType<typeof parse>;
  try {
    root = parse(input.html, { comment: false });
  } catch {
    throw new RedditAdapterError(
      "REDDIT_COMMENT_SCHEMA_DRIFT",
      "Reddit comment HTML could not be parsed.",
      "schema_drift",
    );
  }
  const nodes = root.querySelectorAll("shreddit-comment");
  if (
    nodes.length === 0 &&
    input.html.trim().length > 0 &&
    !/total-comments="0"/iu.test(input.html)
  )
    throw new RedditAdapterError(
      "REDDIT_COMMENT_SCHEMA_DRIFT",
      "Expected shreddit-comment elements were absent.",
      "schema_drift",
    );
  const raw: RedditCommentCandidate[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const thingId = stripThing(attr(node, "thingid", "thingId", "id"));
    const sourceNativeId = thingId;
    const parentSourceNativeId = stripThing(attr(node, "parentid", "parentId", "parent-id"));
    const authorValue = attr(node, "author");
    const author =
      authorValue === "[deleted]" || authorValue === "[removed]" ? undefined : authorValue;
    let bodyNode: HTMLElement | null = null;
    if (thingId !== undefined)
      bodyNode =
        node.querySelector(`#t1_${thingId}-post-rtjson-content`) ??
        node.querySelector(`#${thingId}-post-rtjson-content`);
    bodyNode ??= node.querySelector("[id$='-post-rtjson-content']");
    const normalized = normalizeBody(bodyNode?.innerText ?? "");
    if (normalized.length === 0 || normalized === "[deleted]" || normalized === "[removed]")
      continue;
    const bounded = boundedBody(normalized);
    const rawPermalink = attr(node, "permalink");
    const permalink =
      rawPermalink === undefined ? undefined : canonicalRedditCommentUrl(rawPermalink);
    const score = integer(attr(node, "score"));
    const createdAt = date(attr(node, "created", "created-timestamp"));
    const identity =
      sourceNativeId ?? permalink ?? `${author ?? ""}\n${bounded.body}\n${createdAt ?? ""}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    raw.push({
      ...(sourceNativeId === undefined ? {} : { sourceNativeId }),
      ...(parentSourceNativeId === undefined ? {} : { parentSourceNativeId }),
      ...(author === undefined ? {} : { author }),
      body: bounded.body,
      ...(score === undefined ? {} : { score }),
      ...(createdAt === undefined ? {} : { createdAt }),
      ...(permalink === undefined ? {} : { permalink }),
      sequence: 0,
      limitations: bounded.truncated
        ? ["Comment body was truncated at the bounded 4,000-character limit."]
        : [],
    });
  }
  raw.sort(
    (left, right) =>
      (right.score ?? -1) - (left.score ?? -1) ||
      (left.sourceNativeId ?? "").localeCompare(right.sourceNativeId ?? ""),
  );
  const comments = raw
    .slice(0, input.maximumComments)
    .map((comment, sequence) => ({ ...comment, sequence }));
  const match = /total-comments="(\d+)"/iu.exec(input.html);
  const totalComments = match?.[1] === undefined ? undefined : Number(match[1]);
  return {
    comments,
    ...(totalComments !== undefined && Number.isInteger(totalComments) ? { totalComments } : {}),
  };
}

export function buildShredditCommentsUrl(threadUrl: string): string | undefined {
  const ref = redditPostRef(threadUrl);
  if (ref === undefined) return undefined;
  return `https://www.reddit.com/svc/shreddit/comments/r/${ref.subreddit}/t3_${ref.postId}?sort=top`;
}

export async function fetchShredditComments(input: {
  threadUrl: string;
  threadArtifactId?: string;
  clients: CommunityHttpClients;
  configuration: SourceAdapterConfiguration;
  maximumComments: number;
  observedAt: string;
  signal?: AbortSignal;
}): Promise<{
  comments: RedditCommentCandidate[];
  totalComments?: number;
  observation?: CommunityEngagementObservationV1;
  attempt: RedditLaneAttempt;
}> {
  const url = buildShredditCommentsUrl(input.threadUrl);
  const started = Date.now();
  if (url === undefined)
    return {
      comments: [],
      attempt: {
        adapterId: "reddit_shreddit_comments",
        ...(input.threadArtifactId === undefined
          ? {}
          : { threadArtifactId: input.threadArtifactId }),
        attempted: false,
        requestCount: 0,
        durationMs: 0,
        rawItems: 0,
        acceptedItems: 0,
        outcome: "failed",
        safeFailureCode: "REDDIT_COMMENT_THREAD_INVALID",
        safeFailureMessage: "Thread URL was not a valid Reddit comments URL.",
      },
    };
  try {
    const response = await input.clients.reddit.requestText({
      providerId: "reddit_shreddit_comments",
      url,
      headers: { "User-Agent": input.clients.userAgent, Accept: "text/html" },
      timeoutMs: input.configuration.reddit.commentTimeoutMs,
      maxResponseBytes: input.configuration.reddit.maximumHtmlResponseBytes,
      expectedContentTypes: ["text/html"],
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    const parsed = parseShredditComments({
      html: response.data,
      maximumComments: input.maximumComments,
      maximumBytes: input.configuration.reddit.maximumHtmlResponseBytes,
    });
    const observation =
      parsed.totalComments === undefined
        ? undefined
        : {
            observedAt: input.observedAt,
            source: "reddit_live_comments" as const,
            comments: parsed.totalComments,
            confidence: 0.95,
            stalePossible: false,
            limitations: [],
          };
    return {
      comments: parsed.comments,
      ...(parsed.totalComments === undefined ? {} : { totalComments: parsed.totalComments }),
      ...(observation === undefined ? {} : { observation }),
      attempt: {
        adapterId: "reddit_shreddit_comments",
        ...(input.threadArtifactId === undefined
          ? {}
          : { threadArtifactId: input.threadArtifactId }),
        attempted: true,
        requestCount: response.attempts,
        durationMs: Date.now() - started,
        rawItems: parsed.comments.length,
        acceptedItems: parsed.comments.length,
        outcome: parsed.comments.length === 0 ? "zero_results" : "success",
      },
    };
  } catch (error) {
    const mapped = mapRedditHttpError(error, "REDDIT_COMMENT");
    return {
      comments: [],
      attempt: {
        adapterId: "reddit_shreddit_comments",
        ...(input.threadArtifactId === undefined
          ? {}
          : { threadArtifactId: input.threadArtifactId }),
        attempted: true,
        requestCount: 1,
        durationMs: Date.now() - started,
        rawItems: 0,
        acceptedItems: 0,
        outcome: mapped.outcome,
        safeFailureCode: mapped.code,
        safeFailureMessage: mapped.message,
      },
    };
  }
}
