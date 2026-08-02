import type { HackerNewsAlgoliaHit } from "./hacker-news-algolia-schema.js";
import type { HackerNewsFirebaseItem } from "./hacker-news-firebase-schema.js";

export function applyHackerNewsItemEnrichment(
  hit: HackerNewsAlgoliaHit,
  item: HackerNewsFirebaseItem | null,
): HackerNewsAlgoliaHit {
  if (item === null) return hit;
  return {
    ...hit,
    ...(item.title === undefined ? {} : { title: item.title }),
    ...(item.url === undefined ? {} : { url: item.url }),
    ...(item.by === undefined ? {} : { author: item.by }),
    ...(item.score === undefined ? {} : { points: item.score }),
    ...(item.descendants === undefined ? {} : { num_comments: item.descendants }),
    ...(item.time === undefined ? {} : { created_at: new Date(item.time * 1000).toISOString() }),
  };
}
