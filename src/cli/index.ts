#!/usr/bin/env node
import { loadProjectEnvironment } from "../config/index.js";
import { safeErrorMessage } from "../http/index.js";
import { pathToFileURL } from "node:url";
import { parseCliArguments } from "./arguments.js";
import { ExitCode } from "./exit-codes.js";
import { formatDiscoverySummary } from "./print-summary.js";
import { runDiscoveryFromFile } from "./run-discovery.js";

export async function main(args: string[]): Promise<number> {
  const environment = loadProjectEnvironment();
  const secrets = [
    environment["DISCOVERY_TAVILY_API_KEY"],
    environment["DISCOVERY_BRAVE_API_KEY"],
    environment["DISCOVERY_GITHUB_TOKEN"],
  ].filter((value): value is string => Boolean(value));

  let parsed;
  try {
    parsed = parseCliArguments(args);
  } catch (error) {
    console.error(safeErrorMessage(error, secrets));
    return ExitCode.invalidArguments;
  }

  try {
    const run = await runDiscoveryFromFile(parsed.inputPath, parsed.outputPath, {
      providerMode: parsed.providerMode ?? "fixture_only",
      ...(parsed.providerPolicy === undefined ? {} : { providerPolicy: parsed.providerPolicy }),
      ...(parsed.extractionMode === undefined ? {} : { extractionMode: parsed.extractionMode }),
      ...(parsed.maximumExtractions === undefined
        ? {}
        : { maximumExtractions: parsed.maximumExtractions }),
      ...(parsed.structuredContentMode === undefined
        ? {}
        : { structuredContentMode: parsed.structuredContentMode }),
      ...(parsed.maximumStructuredResources === undefined
        ? {}
        : { maximumStructuredResources: parsed.maximumStructuredResources }),
      ...(parsed.maximumDocumentResources === undefined
        ? {}
        : { maximumDocumentResources: parsed.maximumDocumentResources }),
      ...(parsed.sourceAdapterMode === undefined
        ? {}
        : { sourceAdapterMode: parsed.sourceAdapterMode }),
      ...(parsed.sourceFamilies === undefined ? {} : { sourceFamilies: parsed.sourceFamilies }),
      ...(parsed.maximumHiringTargets === undefined
        ? {}
        : { maximumHiringTargets: parsed.maximumHiringTargets }),
      ...(parsed.maximumHiringBoardsPerTarget === undefined
        ? {}
        : { maximumHiringBoardsPerTarget: parsed.maximumHiringBoardsPerTarget }),
      ...(parsed.maximumHiringJobsPerBoard === undefined
        ? {}
        : { maximumHiringJobsPerBoard: parsed.maximumHiringJobsPerBoard }),
      ...(parsed.redditDepth === undefined ? {} : { redditDepth: parsed.redditDepth }),
      ...(parsed.maximumRedditQueries === undefined
        ? {}
        : { maximumRedditQueries: parsed.maximumRedditQueries }),
      ...(parsed.maximumRedditSubreddits === undefined
        ? {}
        : { maximumRedditSubreddits: parsed.maximumRedditSubreddits }),
      ...(parsed.maximumRedditThreads === undefined
        ? {}
        : { maximumRedditThreads: parsed.maximumRedditThreads }),
      ...(parsed.maximumRedditThreadDrill === undefined
        ? {}
        : { maximumRedditThreadDrill: parsed.maximumRedditThreadDrill }),
      ...(parsed.githubDepth === undefined ? {} : { githubDepth: parsed.githubDepth }),
      ...(parsed.maximumGitHubQueries === undefined
        ? {}
        : { maximumGitHubQueries: parsed.maximumGitHubQueries }),
      ...(parsed.maximumGitHubRepositories === undefined
        ? {}
        : { maximumGitHubRepositories: parsed.maximumGitHubRepositories }),
      ...(parsed.maximumGitHubThreadDrill === undefined
        ? {}
        : { maximumGitHubThreadDrill: parsed.maximumGitHubThreadDrill }),
      ...(parsed.youtubeDepth === undefined ? {} : { youtubeDepth: parsed.youtubeDepth }),
      environment,
    });
    console.log(
      formatDiscoverySummary(run.result, run.outputPath, {
        providerMode: run.providerMode,
        providerPolicy: run.providerPolicy,
        ...("telemetryPath" in run ? { telemetryPath: run.telemetryPath } : {}),
        ...("policyTracePath" in run ? { policyTracePath: run.policyTracePath } : {}),
        extractionMode: run.extractionMode,
        ...("frontierPath" in run ? { frontierPath: run.frontierPath } : {}),
        ...("extractedContentPath" in run
          ? { extractedContentPath: run.extractedContentPath }
          : {}),
        ...("extractionTelemetryPath" in run
          ? { extractionTelemetryPath: run.extractionTelemetryPath }
          : {}),
        structuredContentMode: run.structuredContentMode,
        ...("structuredContentPath" in run
          ? { structuredContentPath: run.structuredContentPath }
          : {}),
        ...("contentParseTelemetryPath" in run
          ? { contentParseTelemetryPath: run.contentParseTelemetryPath }
          : {}),
        sourceAdapterMode: run.sourceAdapterMode,
        ...("sourceTargetPlanPath" in run
          ? { sourceTargetPlanPath: run.sourceTargetPlanPath }
          : {}),
        ...("jobCollectionPath" in run ? { jobCollectionPath: run.jobCollectionPath } : {}),
        ...("hiringSignalsPath" in run ? { hiringSignalsPath: run.hiringSignalsPath } : {}),
        ...("sourceAdapterTelemetryPath" in run
          ? { sourceAdapterTelemetryPath: run.sourceAdapterTelemetryPath }
          : {}),
        ...("developerSourcePlanPath" in run
          ? { developerSourcePlanPath: run.developerSourcePlanPath }
          : {}),
        ...("developerRepositoryCollectionPath" in run
          ? { developerRepositoryCollectionPath: run.developerRepositoryCollectionPath }
          : {}),
        ...("developerThreadManifestPath" in run
          ? { developerThreadManifestPath: run.developerThreadManifestPath }
          : {}),
        ...("developerThreadMetadataPath" in run
          ? { developerThreadMetadataPath: run.developerThreadMetadataPath }
          : {}),
        ...("developerCommentManifestPath" in run
          ? { developerCommentManifestPath: run.developerCommentManifestPath }
          : {}),
        ...("developerCommentMetadataPath" in run
          ? { developerCommentMetadataPath: run.developerCommentMetadataPath }
          : {}),
        ...("developerSignalsPath" in run
          ? { developerSignalsPath: run.developerSignalsPath }
          : {}),
        ...("developerSourceTelemetryPath" in run
          ? { developerSourceTelemetryPath: run.developerSourceTelemetryPath }
          : {}),
        ...("videoSourcePlanPath" in run ? { videoSourcePlanPath: run.videoSourcePlanPath } : {}),
        ...("videoCollectionPath" in run ? { videoCollectionPath: run.videoCollectionPath } : {}),
        ...("transcriptManifestPath" in run
          ? { transcriptManifestPath: run.transcriptManifestPath }
          : {}),
        ...("videoCommentManifestPath" in run
          ? { videoCommentManifestPath: run.videoCommentManifestPath }
          : {}),
        ...("videoSignalsPath" in run ? { videoSignalsPath: run.videoSignalsPath } : {}),
        ...("videoSourceTelemetryPath" in run
          ? { videoSourceTelemetryPath: run.videoSourceTelemetryPath }
          : {}),
        ...("specializedSourceContextPath" in run
          ? { specializedSourceContextPath: run.specializedSourceContextPath }
          : {}),
        ...("specializedSourceCandidatesPath" in run
          ? { specializedSourceCandidatesPath: run.specializedSourceCandidatesPath }
          : {}),
        ...("specializedSourcePlanPath" in run
          ? { specializedSourcePlanPath: run.specializedSourcePlanPath }
          : {}),
        ...("specializedFindingsPath" in run
          ? { specializedFindingsPath: run.specializedFindingsPath }
          : {}),
        ...("specializedSignalsPath" in run
          ? { specializedSignalsPath: run.specializedSignalsPath }
          : {}),
        ...("specializedSourceTelemetryPath" in run
          ? { specializedSourceTelemetryPath: run.specializedSourceTelemetryPath }
          : {}),
      }),
    );
    return ExitCode.success;
  } catch (error) {
    console.error(safeErrorMessage(error, secrets));
    return ExitCode.executionFailure;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2));
}
