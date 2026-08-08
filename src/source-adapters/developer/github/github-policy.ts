import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type { GitHubDepth } from "../../contracts/developer.js";

export const GITHUB_SOURCE_POLICY_VERSION = "c1-j3.github-policy.v1";
export const GITHUB_QUERY_SANITIZER_VERSION = "c1-j3.github-query-sanitizer.v1";
export const GITHUB_QUERY_PLANNER_VERSION = "c1-j3.developer-query-planner.v1";
export const GITHUB_REPOSITORY_PLANNER_VERSION = "c1-j3.repository-planner.v1";
export const GITHUB_RETRIEVAL_POLICY_VERSION = "c1-j3.github-retrieval.v1";
export const GITHUB_DRILL_POLICY_VERSION = "c1-j3.github-drill.v1";
export const GITHUB_REPOSITORY_NORMALIZER_VERSION = "c1-j3.repository-normalizer.v1";
export const DEVELOPER_SIGNAL_RULES_VERSION = "c1-j3.developer-signals.v1";

const depthDefaults = {
  quick: { discovery: 15, repositories: 5, drill: 3, comments: 10, releases: 3 },
  default: { discovery: 30, repositories: 8, drill: 5, comments: 15, releases: 5 },
  deep: { discovery: 60, repositories: 15, drill: 8, comments: 20, releases: 5 },
} as const;

export interface GitHubEffectivePolicy {
  depth: GitHubDepth;
  maximumQueries: number;
  maximumRepositoryTargets: number;
  maximumDiscoveryItems: number;
  maximumThreadsDrilled: number;
  maximumCommentsPerThread: number;
  maximumTotalComments: number;
  maximumReleasesPerRepository: number;
}

export function effectiveGitHubPolicy(
  configuration: SourceAdapterConfiguration,
): GitHubEffectivePolicy {
  const github = configuration.github;
  const preset = depthDefaults[github.depth];
  const configuredDrill =
    github.depth === "quick"
      ? github.maximumThreadDrillQuick
      : github.depth === "deep"
        ? github.maximumThreadDrillDeep
        : github.maximumThreadDrillDefault;
  return {
    depth: github.depth,
    maximumQueries: github.maximumQueries,
    maximumRepositoryTargets: Math.min(github.maximumRepositoryTargets, preset.repositories),
    maximumDiscoveryItems: Math.min(github.maximumDiscoveryItems, preset.discovery),
    maximumThreadsDrilled: Math.min(configuredDrill, preset.drill),
    maximumCommentsPerThread: Math.min(github.maximumCommentsPerThread, preset.comments),
    maximumTotalComments: github.maximumTotalComments,
    maximumReleasesPerRepository: Math.min(github.maximumReleasesPerRepository, preset.releases),
  };
}

export const GITHUB_LOCAL_RANKING_POLICY = {
  relevanceWeight: 1,
  maximumReactionBonus: 0.12,
  maximumCommentBonus: 0.1,
  maximumFreshnessBonus: 0.08,
  forkPenalty: 0.12,
} as const;

export function assertGitHubApiUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "api.github.com") {
    throw new Error(
      "GITHUB_HTTP_ERROR: GitHub API requests are restricted to https://api.github.com.",
    );
  }
  return url;
}

export function publicGitHubUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || (host !== "github.com" && host !== "www.github.com"))
      return undefined;
    url.hostname = "github.com";
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

const OWNER_REPO = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100})$/u;
export function normalizeGitHubRepositoryFullName(value: string): string | undefined {
  const normalized = value
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//iu, "")
    .replace(/[?#].*$/u, "")
    .replace(/\/$/u, "");
  const path = normalized.split("/").slice(0, 2).join("/");
  const match = OWNER_REPO.exec(path);
  if (
    match?.[1] === undefined ||
    match[2] === undefined ||
    match[1] === "." ||
    match[2] === "." ||
    match[2] === ".."
  )
    return undefined;
  return `${match[1]}/${match[2]}`;
}

export function githubRepositoryFromUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !["github.com", "www.github.com"].includes(url.hostname.toLowerCase())
    )
      return undefined;
    const parts = url.pathname.split("/").filter(Boolean);
    const owner = parts[0];
    const repository = parts[1];
    if (owner === undefined || repository === undefined) return undefined;
    return normalizeGitHubRepositoryFullName(`${owner}/${repository}`);
  } catch {
    return undefined;
  }
}

const RESTRICTED_MISSION =
  /\b(?:porn(?:ography)?|explicit sexual|sexual content|self[- ]?harm|suicid(?:e|al)|buy(?:ing)?\s+(?:drugs?|weapons?|guns?)|make\s+(?:a\s+)?(?:bomb|explosive)|weapon construction|malware deployment|credential theft|steal passwords|bypass security controls)\b/iu;
export function developerMissionSafetyExcluded(text: string): boolean {
  return RESTRICTED_MISSION.test(text.normalize("NFKC"));
}
