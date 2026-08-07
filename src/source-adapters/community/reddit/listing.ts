import { parse, type HTMLElement } from "node-html-parser";
import type { CommunityQueryV1, SubredditTargetV1 } from "../../contracts/community.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { CommunityHttpClients } from "./reddit-http.js";
import { RedditAdapterError, mapRedditHttpError } from "./reddit-error.js";
import { canonicalRedditThreadUrl, redditPostRef, subredditSafetyExcluded } from "./reddit-url.js";
import { redditRelevance } from "./relevance.js";
import type { RedditLaneAttempt, RedditThreadCandidate } from "./types.js";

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
function sourceSafety(node: HTMLElement): string | undefined {
  const values = [attr(node, "nsfw", "is-nsfw", "over-18", "over_18", "content-warning")].filter(
    (value): value is string => value !== undefined,
  );
  return values.find((value) => /true|nsfw|adult|18/iu.test(value));
}

export function parseShredditListing(input: {
  html: string;
  query: CommunityQueryV1;
  target: SubredditTargetV1;
  sourceUrl: string;
  observedAt: string;
  maximumBytes: number;
}): RedditThreadCandidate[] {
  if (new TextEncoder().encode(input.html).byteLength > input.maximumBytes)
    throw new RedditAdapterError(
      "REDDIT_LISTING_RESPONSE_TOO_LARGE",
      "Reddit listing exceeded the configured response limit.",
    );
  if (challenge(input.html))
    throw new RedditAdapterError(
      "REDDIT_LISTING_CHALLENGE_DETECTED",
      "Reddit returned a challenge/interstitial page.",
      "challenge_detected",
    );
  let root: ReturnType<typeof parse>;
  try {
    root = parse(input.html, { comment: false });
  } catch {
    throw new RedditAdapterError(
      "REDDIT_LISTING_SCHEMA_DRIFT",
      "Reddit listing HTML could not be parsed.",
      "schema_drift",
    );
  }
  const cards = root.querySelectorAll("shreddit-post");
  if (cards.length === 0 && input.html.trim().length > 0)
    throw new RedditAdapterError(
      "REDDIT_LISTING_SCHEMA_DRIFT",
      "Expected shreddit-post elements were absent.",
      "schema_drift",
    );
  const output: RedditThreadCandidate[] = [];
  for (const card of cards) {
    const rawPermalink = attr(card, "permalink");
    const canonical =
      rawPermalink === undefined ? undefined : canonicalRedditThreadUrl(rawPermalink);
    if (canonical === undefined) continue;
    const ref = redditPostRef(canonical);
    if (ref === undefined || subredditSafetyExcluded(ref.subreddit)) continue;
    const title = attr(card, "post-title");
    const subreddit = attr(card, "subreddit-name")?.replace(/^r\//iu, "") ?? ref.subreddit;
    const author = attr(card, "author");
    const createdAt = date(attr(card, "created-timestamp", "created"));
    const upvotes = integer(attr(card, "score"));
    const comments = integer(attr(card, "comment-count", "commentcount"));
    const safety = sourceSafety(card);
    const relevance = redditRelevance(input.query.query, `${title ?? ""} ${subreddit}`);
    const observation =
      upvotes === undefined && comments === undefined
        ? []
        : [
            {
              observedAt: input.observedAt,
              source: "reddit_live_listing" as const,
              ...(upvotes === undefined ? {} : { upvotes }),
              ...(comments === undefined ? {} : { comments }),
              confidence: 0.95,
              stalePossible: false,
              limitations: [],
            },
          ];
    output.push({
      postId: ref.postId,
      ...(title === undefined ? {} : { title }),
      ...(author === undefined || author === "[deleted]" || author === "[removed]"
        ? {}
        : { author }),
      url: canonical,
      subreddit,
      ...(createdAt === undefined ? {} : { createdAt }),
      queryIds: [input.query.queryId],
      queryIntents: [input.query.intent],
      queryTexts: [input.query.query],
      dedicated: input.target.dedicated,
      dedicatedRelationshipConfidence: input.target.confidence,
      dateConfidence: createdAt === undefined ? 0.35 : 0.95,
      relevanceScore: relevance,
      redditLocalScore: relevance,
      selectedForDrill: false,
      selectionReasons: [
        input.target.dedicated
          ? `Discovered from the validated dedicated r/${input.target.subreddit} listing lane.`
          : `Discovered from the selected r/${input.target.subreddit} listing lane.`,
      ],
      contentSafetyExcluded: safety !== undefined,
      ...(safety === undefined ? {} : { contentSafetyIndicator: safety }),
      provenance: [
        {
          adapterId: "reddit_shreddit_listing",
          method: input.target.dedicated ? "dedicated_listing" : "subreddit_listing",
          observedAt: input.observedAt,
          sourceUrl: input.sourceUrl,
        },
      ],
      engagementObservations: observation,
      limitations:
        safety === undefined
          ? []
          : [
              "Source-native content-safety indicator excluded this thread from drill and evidence.",
            ],
    });
  }
  return output;
}

export function buildShredditListingUrl(input: {
  target: SubredditTargetV1;
  sort: "top" | "hot" | "new" | "rising";
  timeframe: string;
}): string {
  const base = `https://www.reddit.com/svc/shreddit/community-more-posts/${input.sort}/?name=${encodeURIComponent(input.target.subreddit)}`;
  return input.sort === "top" ? `${base}&t=${input.timeframe}` : base;
}

export async function fetchShredditListing(input: {
  clients: CommunityHttpClients;
  configuration: SourceAdapterConfiguration;
  query: CommunityQueryV1;
  target: SubredditTargetV1;
  sort: "top" | "hot" | "new" | "rising";
  timeframe: string;
  observedAt: string;
  signal?: AbortSignal;
}): Promise<{ threads: RedditThreadCandidate[]; attempt: RedditLaneAttempt; url: string }> {
  const url = buildShredditListingUrl({
    target: input.target,
    sort: input.sort,
    timeframe: input.timeframe,
  });
  const started = Date.now();
  try {
    const response = await input.clients.reddit.requestText({
      providerId: "reddit_shreddit_listing",
      url,
      headers: { "User-Agent": input.clients.userAgent, Accept: "text/html" },
      timeoutMs: input.configuration.reddit.listingTimeoutMs,
      maxResponseBytes: input.configuration.reddit.maximumHtmlResponseBytes,
      expectedContentTypes: ["text/html"],
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    const threads = parseShredditListing({
      html: response.data,
      query: input.query,
      target: input.target,
      sourceUrl: url,
      observedAt: input.observedAt,
      maximumBytes: input.configuration.reddit.maximumHtmlResponseBytes,
    });
    return {
      threads,
      url,
      attempt: {
        adapterId: "reddit_shreddit_listing",
        queryId: input.query.queryId,
        subreddit: input.target.subreddit,
        attempted: true,
        requestCount: response.attempts,
        durationMs: Date.now() - started,
        rawItems: threads.length,
        acceptedItems: threads.length,
        outcome: threads.length === 0 ? "zero_results" : "success",
      },
    };
  } catch (error) {
    const mapped = mapRedditHttpError(error, "REDDIT_LISTING");
    return {
      threads: [],
      url,
      attempt: {
        adapterId: "reddit_shreddit_listing",
        queryId: input.query.queryId,
        subreddit: input.target.subreddit,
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
