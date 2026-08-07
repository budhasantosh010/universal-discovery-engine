import { XMLParser } from "fast-xml-parser";
import { parse as parseHtml } from "node-html-parser";
import type { CommunityQueryV1, SubredditTargetV1 } from "../../contracts/community.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { CommunityHttpClients } from "./reddit-http.js";
import { RedditAdapterError, mapRedditHttpError } from "./reddit-error.js";
import { canonicalRedditThreadUrl, redditPostRef, subredditSafetyExcluded } from "./reddit-url.js";
import { redditRelevance } from "./relevance.js";
import type { RedditLaneAttempt, RedditThreadCandidate } from "./types.js";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  processEntities: false,
  htmlEntities: false,
  trimValues: true,
});

function asArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}
function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    const candidate = object["#text"] ?? object["text"];
    return typeof candidate === "string" ? candidate.trim() || undefined : undefined;
  }
  return undefined;
}
function attribute(value: unknown, name: string): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const candidate = (value as Record<string, unknown>)[`@_${name}`];
  return typeof candidate === "string" ? candidate.trim() || undefined : undefined;
}
function contentExcerpt(value: unknown): string | undefined {
  const raw = text(value);
  if (raw === undefined) return undefined;
  const normalized = parseHtml(`<div>${raw}</div>`).innerText.replace(/\s+/gu, " ").trim();
  return normalized.length === 0 ? undefined : normalized.slice(0, 500);
}
function validDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

export function redditTimeframe(input: {
  preset?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}): "day" | "week" | "month" | "year" | "all" {
  if (input.preset === "last_24_hours") return "day";
  if (input.preset === "last_7_days") return "week";
  if (input.preset === "last_30_days") return "month";
  if (input.preset === "last_90_days") return "year";
  if (input.preset === "historical") return "all";
  if (input.from !== undefined && input.to !== undefined) {
    const days = Math.max(0, (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000);
    return days <= 1
      ? "day"
      : days <= 7
        ? "week"
        : days <= 30
          ? "month"
          : days <= 365
            ? "year"
            : "all";
  }
  return "month";
}

export function parseRedditAtomFeed(input: {
  xml: string;
  query: CommunityQueryV1;
  sourceUrl: string;
  target?: SubredditTargetV1;
  observedAt: string;
  maximumBytes: number;
}): RedditThreadCandidate[] {
  if (new TextEncoder().encode(input.xml).byteLength > input.maximumBytes)
    throw new RedditAdapterError(
      "REDDIT_RSS_RESPONSE_TOO_LARGE",
      "Reddit RSS exceeded the configured response limit.",
    );
  if (/<!DOCTYPE|<!ENTITY/iu.test(input.xml))
    throw new RedditAdapterError(
      "REDDIT_RSS_INVALID_XML",
      "Reddit RSS contained a prohibited DTD/entity declaration.",
    );
  let document: unknown;
  try {
    document = parser.parse(input.xml) as unknown;
  } catch {
    throw new RedditAdapterError("REDDIT_RSS_INVALID_XML", "Reddit RSS was not valid XML.");
  }
  const root = document as Record<string, unknown>;
  const feed = (root["feed"] ?? root["rss"] ?? root) as Record<string, unknown>;
  const channel = (feed["channel"] ?? feed) as Record<string, unknown>;
  const entries = [...asArray(channel["entry"]), ...asArray(channel["item"])];
  const threads: RedditThreadCandidate[] = [];
  for (const rawEntry of entries) {
    if (rawEntry === null || typeof rawEntry !== "object") continue;
    const entry = rawEntry as Record<string, unknown>;
    const links = asArray(entry["link"]);
    const href = links
      .map((link) => attribute(link, "href") ?? text(link))
      .find((value) => value !== undefined);
    const canonical = href === undefined ? undefined : canonicalRedditThreadUrl(href);
    if (canonical === undefined) continue;
    const ref = redditPostRef(canonical);
    if (ref === undefined || subredditSafetyExcluded(ref.subreddit)) continue;
    const title = text(entry["title"]);
    const authorObject = entry["author"] as Record<string, unknown> | undefined;
    const rawAuthor = authorObject === undefined ? undefined : text(authorObject["name"]);
    const author = rawAuthor?.replace(/^\/?u\//iu, "");
    const category = attribute(entry["category"], "term");
    const subreddit = category?.replace(/^r\//iu, "") || ref.subreddit;
    const updatedAt = validDate(
      text(entry["updated"]) ?? text(entry["pubDate"]) ?? text(entry["published"]),
    );
    const body = contentExcerpt(entry["content"] ?? entry["description"] ?? entry["summary"]);
    const relevance = redditRelevance(
      input.query.query,
      `${title ?? ""} ${body ?? ""} ${subreddit}`,
    );
    const dedicated = input.target?.dedicated === true;
    threads.push({
      postId: ref.postId,
      ...(title === undefined ? {} : { title }),
      ...(body === undefined ? {} : { body }),
      ...(author === undefined || author === "[deleted]" || author === "[removed]"
        ? {}
        : { author }),
      url: canonical,
      subreddit,
      ...(updatedAt === undefined ? {} : { createdAt: updatedAt, updatedAt }),
      queryIds: [input.query.queryId],
      queryIntents: [input.query.intent],
      queryTexts: [input.query.query],
      dedicated,
      dedicatedRelationshipConfidence: input.target?.confidence ?? 0,
      dateConfidence: updatedAt === undefined ? 0.35 : 0.9,
      relevanceScore: relevance,
      redditLocalScore: relevance,
      selectedForDrill: false,
      selectionReasons: [
        input.target === undefined
          ? "Discovered through global Reddit RSS."
          : `Discovered through r/${input.target.subreddit} Reddit RSS.`,
      ],
      contentSafetyExcluded: false,
      provenance: [
        {
          adapterId: "reddit_rss_search",
          method: input.target === undefined ? "global_rss" : "subreddit_rss",
          observedAt: input.observedAt,
          sourceUrl: input.sourceUrl,
        },
      ],
      engagementObservations: [],
      limitations: [
        "Reddit RSS does not expose reliable post score/comment metrics; missing engagement remains unknown.",
      ],
    });
  }
  return threads;
}

export function buildRedditRssUrl(input: {
  query: CommunityQueryV1;
  target?: SubredditTargetV1;
  timeframe: string;
}): string {
  const q = encodeURIComponent(input.query.query);
  if (input.target === undefined)
    return `https://www.reddit.com/search.rss?q=${q}&sort=relevance&t=${input.timeframe}`;
  return `https://www.reddit.com/r/${input.target.subreddit}/search.rss?q=${q}&restrict_sr=on&sort=relevance&t=${input.timeframe}`;
}

export function buildRedditListingRssUrl(input: {
  subreddit: string;
  sort: "top" | "hot" | "new";
  timeframe: string;
}): string {
  const suffix = input.sort === "top" ? `?t=${input.timeframe}` : "";
  return `https://www.reddit.com/r/${input.subreddit}/${input.sort}.rss${suffix}`;
}

export async function fetchRedditRss(input: {
  clients: CommunityHttpClients;
  configuration: SourceAdapterConfiguration;
  query: CommunityQueryV1;
  target?: SubredditTargetV1;
  url: string;
  observedAt: string;
  signal?: AbortSignal;
}): Promise<{ threads: RedditThreadCandidate[]; attempt: RedditLaneAttempt }> {
  const started = Date.now();
  try {
    const response = await input.clients.reddit.requestText({
      providerId: "reddit_rss_search",
      url: input.url,
      headers: {
        "User-Agent": input.clients.userAgent,
        Accept: "application/atom+xml, application/rss+xml, application/xml, text/xml",
      },
      timeoutMs: input.configuration.reddit.rssTimeoutMs,
      maxResponseBytes: input.configuration.reddit.maximumRssResponseBytes,
      expectedContentTypes: [
        "application/atom+xml",
        "application/rss+xml",
        "application/xml",
        "text/xml",
        "text/xml",
      ],
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    const threads = parseRedditAtomFeed({
      xml: response.data,
      query: input.query,
      sourceUrl: input.url,
      ...(input.target === undefined ? {} : { target: input.target }),
      observedAt: input.observedAt,
      maximumBytes: input.configuration.reddit.maximumRssResponseBytes,
    });
    return {
      threads,
      attempt: {
        adapterId: "reddit_rss_search",
        queryId: input.query.queryId,
        ...(input.target === undefined ? {} : { subreddit: input.target.subreddit }),
        attempted: true,
        requestCount: response.attempts,
        durationMs: Date.now() - started,
        rawItems: threads.length,
        acceptedItems: threads.length,
        outcome: threads.length === 0 ? "zero_results" : "success",
      },
    };
  } catch (error) {
    const mapped = mapRedditHttpError(error, "REDDIT_RSS");
    return {
      threads: [],
      attempt: {
        adapterId: "reddit_rss_search",
        queryId: input.query.queryId,
        ...(input.target === undefined ? {} : { subreddit: input.target.subreddit }),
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
