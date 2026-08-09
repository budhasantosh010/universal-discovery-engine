import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  VideoSourcePlanArtifactV1Schema,
  type VideoSourcePlanArtifactV1,
} from "../../contracts/video.js";
import { deterministicVideoSourcePlanId } from "../../contracts/video-identity.js";
import { planVideoQueries } from "./video-query-planner.js";

export const VIDEO_SOURCE_PLAN_VERSION = "video_source_plan@1.0.0";

function temporalWindow(request: DiscoveryRequestV1, now: Date): { from?: string; to?: string } {
  if (request.temporal?.startDate !== undefined || request.temporal?.endDate !== undefined)
    return {
      ...(request.temporal.startDate === undefined ? {} : { from: request.temporal.startDate }),
      ...(request.temporal.endDate === undefined ? {} : { to: request.temporal.endDate }),
    };
  if (request.temporal?.intent === "historical") return {};
  const days = request.temporal?.maxAgeDays ?? 30;
  return { from: new Date(now.getTime() - days * 86_400_000).toISOString(), to: now.toISOString() };
}

function depthValue<T>(depth: "quick" | "default" | "deep", quick: T, normal: T, deep: T): T {
  return depth === "quick" ? quick : depth === "deep" ? deep : normal;
}

export function buildVideoSourcePlan(input: {
  request: DiscoveryRequestV1;
  configuration: SourceAdapterConfiguration;
  now?: Date;
}): VideoSourcePlanArtifactV1 {
  const queries = planVideoQueries({ request: input.request, configuration: input.configuration });
  const depth = input.configuration.youtube.depth;
  const withoutId: Omit<VideoSourcePlanArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "video_source_plan.v1",
    requestId: input.request.requestId ?? "request",
    sourceFamily: "video",
    platform: "youtube",
    temporalWindow: temporalWindow(input.request, input.now ?? new Date()),
    queries,
    policy: {
      depth,
      maximumQueries: input.configuration.youtube.maximumQueries,
      maximumSearchResults: depthValue(
        depth,
        input.configuration.youtube.searchResultsQuick,
        input.configuration.youtube.searchResultsDefault,
        input.configuration.youtube.searchResultsDeep,
      ),
      maximumMetadataDetails: input.configuration.youtube.maximumMetadataDetails,
      maximumTranscriptDrill: depthValue(
        depth,
        input.configuration.youtube.transcriptDrillQuick,
        input.configuration.youtube.transcriptDrillDefault,
        input.configuration.youtube.transcriptDrillDeep,
      ),
      maximumCommentVideos: input.configuration.youtube.commentsEnabled
        ? input.configuration.youtube.maximumCommentVideos
        : 0,
      maximumCommentsPerVideo: input.configuration.youtube.commentsEnabled
        ? input.configuration.youtube.maximumCommentsPerVideo
        : 0,
    },
    summary: {
      queryCandidates: queries.length,
      queriesSelected: queries.filter((query) => query.selected).length,
    },
    warnings: [
      "YouTube search ordering is not treated as exact temporal filtering; accepted videos are filtered after metadata enrichment.",
    ],
  };
  return VideoSourcePlanArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicVideoSourcePlanId(withoutId),
  });
}
