import type { DeveloperQueryV1, DeveloperRepositoryV1 } from "../../contracts/developer.js";
import { GITHUB_LOCAL_RANKING_POLICY } from "./github-policy.js";
import type { GitHubThreadCandidate } from "./types.js";

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "into",
  "issue",
  "github",
  "public",
]);
export function developerTokens(input: string): string[] {
  return [
    ...new Set(
      (input.toLowerCase().match(/[a-z0-9][a-z0-9+.#_-]{2,}/gu) ?? []).filter(
        (word) => !STOP.has(word),
      ),
    ),
  ];
}

export function githubRelevance(
  candidate: GitHubThreadCandidate,
  query: DeveloperQueryV1,
  repository?: DeveloperRepositoryV1,
): number {
  const haystack = new Set(
    developerTokens(
      [
        candidate.title,
        candidate.body,
        candidate.labels.join(" "),
        repository?.description,
        repository?.topics.join(" "),
      ]
        .filter(Boolean)
        .join(" "),
    ),
  );
  const concepts = [...new Set([...query.concepts, ...developerTokens(query.plainTextQuery)])];
  if (concepts.length === 0) return 0;
  const matches = concepts.filter((concept) => haystack.has(concept.toLowerCase())).length;
  const titleTokens = new Set(developerTokens(candidate.title));
  const titleMatches = concepts.filter((concept) => titleTokens.has(concept.toLowerCase())).length;
  const entityBonus =
    query.primaryEntity !== undefined &&
    [candidate.title, candidate.body ?? "", candidate.repositoryFullName]
      .join(" ")
      .toLowerCase()
      .includes(query.primaryEntity.toLowerCase())
      ? 0.15
      : 0;
  return Math.max(
    0,
    Math.min(
      1,
      matches / Math.max(2, Math.min(concepts.length, 8)) +
        Math.min(0.25, titleMatches * 0.08) +
        entityBonus,
    ),
  );
}

export function githubFreshness(candidate: GitHubThreadCandidate, nowMs: number): number {
  const timestamp = Date.parse(candidate.updatedAt ?? candidate.createdAt ?? "");
  if (!Number.isFinite(timestamp)) return 0;
  const days = Math.max(0, (nowMs - timestamp) / 86_400_000);
  return days <= 7 ? 1 : days <= 30 ? 0.7 : days <= 90 ? 0.35 : 0;
}

export function githubLocalScore(input: {
  candidate: GitHubThreadCandidate;
  relevance: number;
  fork: boolean;
  nowMs: number;
}): number {
  const reactionBonus = Math.min(
    GITHUB_LOCAL_RANKING_POLICY.maximumReactionBonus,
    Math.log10((input.candidate.reactions ?? 0) + 1) * 0.04,
  );
  const commentBonus = Math.min(
    GITHUB_LOCAL_RANKING_POLICY.maximumCommentBonus,
    Math.log10((input.candidate.comments ?? 0) + 1) * 0.035,
  );
  const freshnessBonus =
    githubFreshness(input.candidate, input.nowMs) *
    GITHUB_LOCAL_RANKING_POLICY.maximumFreshnessBonus;
  return Math.max(
    0,
    Math.min(
      2,
      input.relevance * GITHUB_LOCAL_RANKING_POLICY.relevanceWeight +
        reactionBonus +
        commentBonus +
        freshnessBonus -
        (input.fork ? GITHUB_LOCAL_RANKING_POLICY.forkPenalty : 0),
    ),
  );
}

export function insideDeveloperTemporalWindow(
  candidate: GitHubThreadCandidate,
  query: DeveloperQueryV1,
  window: { from?: string | undefined; to?: string | undefined },
): boolean {
  const value = query.temporalField === "updated" ? candidate.updatedAt : candidate.createdAt;
  if (value === undefined) return true;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return true;
  if (window.from !== undefined && timestamp < Date.parse(window.from)) return false;
  if (window.to !== undefined && timestamp > Date.parse(window.to)) return false;
  return true;
}
