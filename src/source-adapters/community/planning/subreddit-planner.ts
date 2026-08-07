import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SearchResultsArtifactV2 } from "../../../contracts/search-results-artifact.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import { SubredditTargetV1Schema, type SubredditTargetV1 } from "../../contracts/community.js";
import { deterministicSubredditTargetId } from "../../contracts/community-identity.js";
import {
  normalizeSubredditName,
  subredditFromRedditUrl,
  subredditSafetyExcluded,
} from "../reddit/reddit-url.js";
import type { RedditThreadCandidate } from "../reddit/types.js";

export const SUBREDDIT_PLANNER_VERSION = "subreddit_planner@1.0.0";

interface Candidate {
  subreddit: string;
  type: SubredditTargetV1["type"];
  source: SubredditTargetV1["source"];
  confidence: number;
  dedicated: boolean;
  reasons: string[];
  limitations: string[];
  frequency: number;
}

function entityKey(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/gu, "");
}

function explicitSubreddits(request: DiscoveryRequestV1): string[] {
  const text = `${request.description} ${request.subject.name ?? ""} ${request.subject.description} ${(request.buyerHypotheses ?? []).join(" ")}`;
  const values = [
    ...text.matchAll(/(?:^|\s|https?:\/\/(?:www\.)?reddit\.com\/)r\/([A-Za-z0-9_]{2,21})\b/giu),
  ]
    .map((match) => match[1])
    .filter((value): value is string => value !== undefined);
  return [...new Set(values.map((value) => value.toLowerCase()))];
}

function mergeCandidate(map: Map<string, Candidate>, candidate: Candidate): void {
  const key = candidate.subreddit.toLowerCase();
  const current = map.get(key);
  if (current === undefined) {
    map.set(key, candidate);
    return;
  }
  current.frequency += candidate.frequency;
  current.confidence = Math.max(current.confidence, candidate.confidence);
  current.dedicated ||= candidate.dedicated;
  if (candidate.dedicated) current.type = candidate.type;
  current.reasons = [...new Set([...current.reasons, ...candidate.reasons])];
  current.limitations = [...new Set([...current.limitations, ...candidate.limitations])];
}

export function planSubredditTargets(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  configuration: SourceAdapterConfiguration;
  rssThreads?: RedditThreadCandidate[];
}): { targets: SubredditTargetV1[]; candidates: number; warnings: string[] } {
  const candidates = new Map<string, Candidate>();
  const primaryEntity = input.request.subject.name?.trim();
  const primaryKey = primaryEntity === undefined ? "" : entityKey(primaryEntity);
  for (const subreddit of explicitSubreddits(input.request)) {
    const normalized = normalizeSubredditName(subreddit);
    if (normalized === undefined || subredditSafetyExcluded(normalized)) continue;
    const dedicated = primaryKey.length > 0 && entityKey(normalized) === primaryKey;
    mergeCandidate(candidates, {
      subreddit: normalized,
      type: "explicit",
      source: "user_input",
      confidence: 1,
      dedicated,
      reasons: [
        "The mission explicitly named this subreddit.",
        ...(dedicated ? ["Its normalized name matches the primary mission entity."] : []),
      ],
      limitations: dedicated
        ? []
        : ["An explicit subreddit is not automatically the entity's dedicated home."],
      frequency: 10,
    });
  }
  for (const result of input.searchResults.results) {
    const subreddit = subredditFromRedditUrl(result.url);
    if (subreddit === undefined || subredditSafetyExcluded(subreddit)) continue;
    const dedicated = primaryKey.length > 0 && entityKey(subreddit) === primaryKey;
    mergeCandidate(candidates, {
      subreddit,
      type: dedicated ? "dedicated_entity_home" : "broad_category",
      source: "search_results",
      confidence: dedicated ? 0.9 : 0.65,
      dedicated,
      reasons: [
        dedicated
          ? "A public search result confirms an entity-name-matching subreddit."
          : "A broad web result already points to this Reddit community.",
      ],
      limitations: dedicated
        ? []
        : ["Broad/category subreddit relationship is topical evidence, not entity ownership."],
      frequency: 1,
    });
  }
  for (const thread of input.rssThreads ?? []) {
    const subreddit = normalizeSubredditName(thread.subreddit);
    if (subreddit === undefined || subredditSafetyExcluded(subreddit)) continue;
    const dedicated = primaryKey.length > 0 && entityKey(subreddit) === primaryKey;
    mergeCandidate(candidates, {
      subreddit,
      type: dedicated ? "dedicated_entity_home" : "discovered",
      source: "rss_results",
      confidence: dedicated ? 0.9 : Math.min(0.85, 0.55 + thread.relevanceScore * 0.3),
      dedicated,
      reasons: [
        dedicated
          ? "Global Reddit RSS confirmed the entity-name-matching subreddit."
          : "Global Reddit RSS returned a mission-related thread from this subreddit.",
      ],
      limitations: dedicated
        ? []
        : ["RSS occurrence alone does not prove this is an entity-owned or dedicated community."],
      frequency: 1,
    });
  }
  const ordered = [...candidates.values()]
    .sort(
      (left, right) =>
        Number(right.dedicated) - Number(left.dedicated) ||
        right.confidence - left.confidence ||
        right.frequency - left.frequency ||
        left.subreddit.localeCompare(right.subreddit),
    )
    .slice(0, input.configuration.reddit.maximumDiscoveredSubreddits);
  const targets = ordered
    .slice(0, input.configuration.reddit.maximumSelectedSubreddits)
    .map((candidate) =>
      SubredditTargetV1Schema.parse({
        targetId: deterministicSubredditTargetId({
          requestId: input.request.requestId ?? "request",
          subreddit: candidate.subreddit,
        }),
        subreddit: candidate.subreddit,
        type: candidate.type,
        source: candidate.source,
        confidence: candidate.confidence,
        dedicated: candidate.dedicated,
        selectionReasons: [
          ...candidate.reasons,
          `Selected by ${SUBREDDIT_PLANNER_VERSION} within the bounded subreddit budget.`,
        ],
        limitations: candidate.limitations,
      }),
    );
  return {
    targets,
    candidates: candidates.size,
    warnings:
      ordered.length < candidates.size
        ? ["Additional subreddit candidates were excluded by the configured discovery budget."]
        : [],
  };
}
