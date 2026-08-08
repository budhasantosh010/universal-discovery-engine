import type { DiscoveryRequestV1, SearchResultsArtifactV2 } from "../../../contracts/index.js";
import type { DeveloperRepositoryTargetV1 } from "../../contracts/developer.js";
import { deterministicDeveloperRepositoryTargetId } from "../../contracts/developer-identity.js";
import {
  githubRepositoryFromUrl,
  normalizeGitHubRepositoryFullName,
} from "../github/github-policy.js";

interface Candidate {
  fullName: string;
  source: DeveloperRepositoryTargetV1["source"];
  explicit: boolean;
  confidence: number;
  references: string[];
  reasons: string[];
}

function missionUrls(request: DiscoveryRequestV1): string[] {
  const text = [
    request.description,
    request.subject.name,
    request.subject.description,
    ...(request.buyerHypotheses ?? []),
  ]
    .filter(Boolean)
    .join("\n");
  return text.match(/https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+/giu) ?? [];
}

export function planDeveloperRepositoryTargets(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  maximumTargets: number;
}): DeveloperRepositoryTargetV1[] {
  const requestId = input.request.requestId ?? input.searchResults.requestId;
  const candidates = new Map<string, Candidate>();
  const add = (candidate: Candidate) => {
    const normalized = normalizeGitHubRepositoryFullName(candidate.fullName);
    if (normalized === undefined) return;
    const key = normalized.toLowerCase();
    const current = candidates.get(key);
    if (current === undefined || candidate.confidence > current.confidence)
      candidates.set(key, { ...candidate, fullName: normalized });
    else {
      current.references.push(...candidate.references);
      current.reasons.push(...candidate.reasons);
    }
  };
  for (const url of missionUrls(input.request)) {
    const fullName = githubRepositoryFromUrl(url);
    if (fullName !== undefined)
      add({
        fullName,
        source: "explicit_github_url",
        explicit: true,
        confidence: 1,
        references: [url],
        reasons: ["Repository URL was explicitly present in the mission."],
      });
  }
  const subjectName = input.request.subject.name?.trim();
  if (subjectName !== undefined) {
    const fullName = normalizeGitHubRepositoryFullName(subjectName);
    if (fullName !== undefined && subjectName.includes("/"))
      add({
        fullName,
        source: "mission_entity",
        explicit: true,
        confidence: 0.95,
        references: [subjectName],
        reasons: ["Mission subject is an explicit owner/repository identity."],
      });
  }
  for (const result of input.searchResults.results) {
    const fullName = githubRepositoryFromUrl(result.url);
    if (fullName === undefined) continue;
    add({
      fullName,
      source: "existing_search_result",
      explicit: false,
      confidence: result.credibility === "official" ? 0.9 : 0.72,
      references: [result.id, result.url],
      reasons: ["Existing broad-web discovery contained a public GitHub repository URL."],
    });
  }
  return [...candidates.values()]
    .sort(
      (left, right) =>
        Number(right.explicit) - Number(left.explicit) ||
        right.confidence - left.confidence ||
        left.fullName.localeCompare(right.fullName),
    )
    .slice(0, input.maximumTargets)
    .map((candidate) => {
      const [owner, repository] = candidate.fullName.split("/");
      if (owner === undefined || repository === undefined)
        throw new Error("GITHUB_REPOSITORY_TARGET_INVALID: invalid owner/repository.");
      return {
        targetId: deterministicDeveloperRepositoryTargetId({
          requestId,
          fullName: candidate.fullName,
        }),
        owner,
        repository,
        fullName: candidate.fullName,
        source: candidate.source,
        explicit: candidate.explicit,
        relevanceConfidence: candidate.confidence,
        evidenceReferences: [...new Set(candidate.references)],
        selected: true,
        selectionReasons: [...new Set(candidate.reasons)],
        limitations: [],
      } satisfies DeveloperRepositoryTargetV1;
    });
}
