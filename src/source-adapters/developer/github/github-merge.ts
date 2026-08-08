import type { DeveloperQueryV1, DeveloperRepositoryV1 } from "../../contracts/developer.js";
import type { GitHubThreadCandidate } from "./types.js";
import {
  githubLocalScore,
  githubRelevance,
  insideDeveloperTemporalWindow,
} from "./github-relevance.js";

function identity(candidate: GitHubThreadCandidate): string {
  return `${candidate.repositoryFullName.toLowerCase()}:${candidate.kind}:${String(candidate.nativeNumber)}`;
}

export function mergeGitHubThreadCandidates(candidates: GitHubThreadCandidate[]): {
  threads: GitHubThreadCandidate[];
  duplicatesRemoved: number;
} {
  const merged = new Map<string, GitHubThreadCandidate>();
  let duplicatesRemoved = 0;
  for (const candidate of candidates) {
    const key = identity(candidate);
    const current = merged.get(key);
    if (current === undefined) {
      merged.set(key, candidate);
      continue;
    }
    duplicatesRemoved += 1;
    const preferred =
      (candidate.body?.length ?? 0) > (current.body?.length ?? 0) ? candidate : current;
    const other = preferred === candidate ? current : candidate;
    merged.set(key, {
      ...preferred,
      reactions: Math.max(preferred.reactions ?? 0, other.reactions ?? 0) || undefined,
      comments: Math.max(preferred.comments ?? 0, other.comments ?? 0) || undefined,
      queryIds: [...new Set([...preferred.queryIds, ...other.queryIds])],
      queryIntents: [...new Set([...preferred.queryIntents, ...other.queryIntents])],
      provenance: [
        ...new Map(
          [...preferred.provenance, ...other.provenance].map((entry) => [
            `${entry.adapterId}:${entry.method}:${entry.queryId ?? ""}`,
            entry,
          ]),
        ).values(),
      ],
      limitations: [...new Set([...preferred.limitations, ...other.limitations])],
    });
  }
  return { threads: [...merged.values()], duplicatesRemoved };
}

export function scoreFilterAndSelectDeveloperThreads(input: {
  threads: GitHubThreadCandidate[];
  queries: DeveloperQueryV1[];
  repositories: DeveloperRepositoryV1[];
  temporalWindow: { from?: string | undefined; to?: string | undefined };
  maximumThreads: number;
  maximumDrill: number;
  nowMs?: number;
}): GitHubThreadCandidate[] {
  const queryById = new Map(input.queries.map((query) => [query.queryId, query]));
  const repoByName = new Map(input.repositories.map((repo) => [repo.fullName.toLowerCase(), repo]));
  const nowMs = input.nowMs ?? Date.now();
  const scored = input.threads.flatMap((candidate) => {
    const relevantQueries = candidate.queryIds
      .map((id) => queryById.get(id))
      .filter((value): value is DeveloperQueryV1 => value !== undefined);
    if (relevantQueries.length === 0) return [];
    if (
      !relevantQueries.some((query) =>
        insideDeveloperTemporalWindow(candidate, query, input.temporalWindow),
      )
    )
      return [];
    const repository = repoByName.get(candidate.repositoryFullName.toLowerCase());
    const relevance = Math.max(
      ...relevantQueries.map((query) => githubRelevance(candidate, query, repository)),
    );
    if (relevance < 0.08) return [];
    const localScore = githubLocalScore({
      candidate,
      relevance,
      fork: repository?.fork ?? false,
      nowMs,
    });
    return [{ ...candidate, relevanceScore: relevance, developerLocalScore: localScore }];
  });
  const sorted = scored
    .sort((left, right) => {
      const leftIntent = Number(
        left.queryIntents.some((intent) =>
          [
            "migration",
            "feature_demand",
            "integration_problem",
            "implementation_difficulty",
            "bug",
          ].includes(intent),
        ),
      );
      const rightIntent = Number(
        right.queryIntents.some((intent) =>
          [
            "migration",
            "feature_demand",
            "integration_problem",
            "implementation_difficulty",
            "bug",
          ].includes(intent),
        ),
      );
      return (
        rightIntent - leftIntent ||
        right.relevanceScore - left.relevanceScore ||
        right.developerLocalScore - left.developerLocalScore ||
        Date.parse(right.updatedAt ?? right.createdAt ?? "1970-01-01") -
          Date.parse(left.updatedAt ?? left.createdAt ?? "1970-01-01") ||
        left.url.localeCompare(right.url)
      );
    })
    .slice(0, input.maximumThreads);
  return sorted.map((candidate, index) => ({
    ...candidate,
    selectedForDrill: index < input.maximumDrill,
    selectionReasons:
      index < input.maximumDrill
        ? [
            "Selected by bounded developer drill policy: mission relevance first, intent next, then bounded engagement/freshness.",
          ]
        : [
            "Retained as relevant discovery evidence but not selected for bounded detail/comment drill.",
          ],
  }));
}
