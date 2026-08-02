import type { RawSearchResultV1, SearchExecutionPlanV1 } from "../../contracts/index.js";
import { stripHackerNewsHtml } from "./hacker-news-html.js";
import type { HackerNewsAlgoliaHit } from "./hacker-news-algolia-schema.js";

function validUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}

function safeIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function normalizeHackerNewsHit(
  hit: HackerNewsAlgoliaHit,
  plan: SearchExecutionPlanV1,
  discoveredAt: string,
): RawSearchResultV1 | null {
  const isComment =
    hit._tags?.includes("comment") === true ||
    (hit.comment_text !== null && hit.comment_text !== undefined);
  const storyId = hit.story_id === null || hit.story_id === undefined ? undefined : hit.story_id;
  const discussionId = isComment && storyId !== undefined ? String(storyId) : hit.objectID;
  const title = isComment
    ? `Comment on ${stripHackerNewsHtml(hit.story_title) || "Hacker News discussion"}`
    : stripHackerNewsHtml(hit.title) || "Hacker News discussion";
  const snippet = stripHackerNewsHtml(isComment ? hit.comment_text : (hit.story_text ?? hit.title));
  if (snippet.length === 0) return null;
  const external = isComment ? validUrl(hit.story_url) : validUrl(hit.url);
  const url = isComment
    ? `https://news.ycombinator.com/item?id=${encodeURIComponent(discussionId)}`
    : (external ?? `https://news.ycombinator.com/item?id=${encodeURIComponent(discussionId)}`);
  const publishedAt = safeIso(hit.created_at);
  return {
    providerResultId: hit.objectID,
    queryId: plan.id,
    query: plan.query,
    providerId: "hacker_news_algolia",
    providerCategory: "free",
    discoveryGoal: plan.discoveryGoal,
    searchMethod: plan.searchMethod,
    sourceZone: isComment ? "deep_comments" : plan.sourceZone,
    signalIntent: plan.signalIntent,
    title,
    snippet,
    url,
    ...(hit.author ? { authorOrCompany: hit.author } : {}),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    discoveredAt,
    credibility: "medium",
    riskLevel: "low",
    domainPackIds: plan.domainPackIds,
    raw: {
      hnItemId: hit.objectID,
      ...(storyId === undefined ? {} : { hnStoryId: storyId }),
      ...(hit.points === null || hit.points === undefined ? {} : { points: hit.points }),
      ...(hit.num_comments === null || hit.num_comments === undefined
        ? {}
        : { commentCount: hit.num_comments }),
    },
  };
}
