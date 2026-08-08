import type { DiscoveryRequestV1, SearchResultsArtifactV2 } from "../../../contracts/index.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  DeveloperSourcePlanArtifactV1Schema,
  type DeveloperSourcePlanArtifactV1,
} from "../../contracts/developer.js";
import { deterministicDeveloperSourcePlanId } from "../../contracts/developer-identity.js";
import { effectiveGitHubPolicy } from "../github/github-policy.js";
import { planDeveloperQueries } from "./developer-query-planner.js";
import { planDeveloperRepositoryTargets } from "./repository-target-planner.js";

function temporalWindow(
  request: DiscoveryRequestV1,
  now: Date,
): DeveloperSourcePlanArtifactV1["temporalWindow"] {
  if (request.temporal?.startDate !== undefined || request.temporal?.endDate !== undefined) {
    return {
      ...(request.temporal.startDate === undefined ? {} : { from: request.temporal.startDate }),
      ...(request.temporal.endDate === undefined ? {} : { to: request.temporal.endDate }),
      preset: "custom",
    };
  }
  if (request.temporal?.intent === "historical") return { preset: "historical" };
  const days = request.temporal?.maxAgeDays ?? 30;
  const boundedDays = Math.max(1, Math.min(90, days));
  return {
    from: new Date(now.getTime() - boundedDays * 86_400_000).toISOString(),
    to: now.toISOString(),
    preset:
      boundedDays <= 1
        ? "last_24_hours"
        : boundedDays <= 7
          ? "last_7_days"
          : boundedDays <= 30
            ? "last_30_days"
            : "last_90_days",
  };
}

export function buildDeveloperSourcePlan(input: {
  request: DiscoveryRequestV1;
  searchResults: SearchResultsArtifactV2;
  sourceConfiguration: SourceAdapterConfiguration;
  now?: Date;
}): DeveloperSourcePlanArtifactV1 {
  const policy = effectiveGitHubPolicy(input.sourceConfiguration);
  const queries = planDeveloperQueries({
    request: input.request,
    maximumQueries: policy.maximumQueries,
  });
  const repositoryTargets = planDeveloperRepositoryTargets({
    request: input.request,
    searchResults: input.searchResults,
    maximumTargets: policy.maximumRepositoryTargets,
  });
  const withoutId: Omit<DeveloperSourcePlanArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "developer_source_plan.v1",
    requestId: input.request.requestId ?? input.searchResults.requestId,
    sourceFamily: "developer",
    platform: "github",
    temporalWindow: temporalWindow(input.request, input.now ?? new Date()),
    queries,
    repositoryTargets,
    policy,
    summary: {
      queryCandidates: queries.length,
      queriesSelected: queries.filter((query) => query.selected).length,
      repositoryCandidates: repositoryTargets.length,
      repositoriesSelected: repositoryTargets.filter((target) => target.selected).length,
      explicitRepositories: repositoryTargets.filter((target) => target.explicit).length,
      discoveredRepositories: repositoryTargets.filter((target) => !target.explicit).length,
    },
    warnings:
      repositoryTargets.length === 0
        ? [
            "No explicit GitHub repository target was available before GitHub discovery; repository search and issue/PR discovery may add public targets.",
          ]
        : [],
  };
  return DeveloperSourcePlanArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicDeveloperSourcePlanId(withoutId),
  });
}
