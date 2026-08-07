import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SearchResultsArtifactV2 } from "../../../contracts/search-results-artifact.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  CommunitySourcePlanArtifactV1Schema,
  type CommunityQueryV1,
  type CommunitySourcePlanArtifactV1,
} from "../../contracts/community.js";
import { deterministicCommunitySourcePlanId } from "../../contracts/community-identity.js";
import type { RedditThreadCandidate } from "../reddit/types.js";
import { planCommunityQueries } from "./community-query-planner.js";
import { planSubredditTargets } from "./subreddit-planner.js";

export const COMMUNITY_RETRIEVAL_POLICY_VERSION = "reddit_retrieval_policy@1.0.0";

function temporalWindow(
  request: DiscoveryRequestV1,
  now: Date,
): CommunitySourcePlanArtifactV1["temporalWindow"] {
  if (request.temporal?.startDate !== undefined || request.temporal?.endDate !== undefined)
    return {
      preset: "custom",
      ...(request.temporal.startDate === undefined ? {} : { from: request.temporal.startDate }),
      ...(request.temporal.endDate === undefined ? {} : { to: request.temporal.endDate }),
    };
  if (request.temporal?.intent === "historical") return { preset: "historical" };
  const days = request.temporal?.maxAgeDays ?? 30;
  const preset =
    days <= 1
      ? "last_24_hours"
      : days <= 7
        ? "last_7_days"
        : days <= 30
          ? "last_30_days"
          : days <= 90
            ? "last_90_days"
            : "custom";
  return {
    preset,
    from: new Date(now.getTime() - days * 86_400_000).toISOString(),
    to: now.toISOString(),
  };
}

export function buildCommunitySourcePlan(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  configuration: SourceAdapterConfiguration;
  queries?: CommunityQueryV1[];
  rssThreads?: RedditThreadCandidate[];
  now?: Date;
}): CommunitySourcePlanArtifactV1 {
  const now = input.now ?? new Date();
  const queries =
    input.queries ??
    planCommunityQueries({ request: input.request, configuration: input.configuration, now });
  const subreddits = planSubredditTargets({
    request: input.request,
    searchResults: input.searchResults,
    configuration: input.configuration,
    ...(input.rssThreads === undefined ? {} : { rssThreads: input.rssThreads }),
  });
  const maxDrill = {
    quick: input.configuration.reddit.maximumThreadsDrilledQuick,
    default: input.configuration.reddit.maximumThreadsDrilledDefault,
    deep: input.configuration.reddit.maximumThreadsDrilledDeep,
  }[input.configuration.reddit.depth];
  const withoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "community_source_plan.v1" as const,
    requestId: input.request.requestId ?? input.searchResults.requestId,
    sourceFamily: "community" as const,
    platform: "reddit" as const,
    temporalWindow: temporalWindow(input.request, now),
    queries,
    subredditTargets: subreddits.targets,
    policy: {
      depth: input.configuration.reddit.depth,
      maximumQueries: input.configuration.reddit.maximumQueries,
      maximumDiscoveredSubreddits: input.configuration.reddit.maximumDiscoveredSubreddits,
      maximumSelectedSubreddits: input.configuration.reddit.maximumSelectedSubreddits,
      maximumThreads: input.configuration.reddit.maximumThreads,
      maximumThreadsDrilled: maxDrill,
      maximumCommentsPerThread: input.configuration.reddit.maximumCommentsPerThread,
      maximumTotalComments: input.configuration.reddit.maximumTotalComments,
    },
    summary: {
      queryCandidates: queries.length,
      queriesSelected: queries.filter((query) => query.selected).length,
      subredditCandidates: subreddits.candidates,
      subredditsSelected: subreddits.targets.length,
      dedicatedSubreddits: subreddits.targets.filter((target) => target.dedicated).length,
      broadSubreddits: subreddits.targets.filter((target) => !target.dedicated).length,
    },
    warnings: [
      ...subreddits.warnings,
      `Community retrieval policy: ${COMMUNITY_RETRIEVAL_POLICY_VERSION}.`,
    ],
  };
  return CommunitySourcePlanArtifactV1Schema.parse({
    artifactId: deterministicCommunitySourcePlanId(withoutId),
    ...withoutId,
  });
}
