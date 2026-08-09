import type { LiveProviderPolicy, ProviderRuntimeMode } from "../config/index.js";
import type { ExtractionMode, StructuredContentMode } from "../extraction/index.js";
import type {
  ExecutableSourceFamily,
  GitHubDepth,
  RedditDepth,
  VideoDepth,
  SourceAdapterMode,
} from "../source-adapters/config/source-adapter-config.js";

export interface CliArguments {
  inputPath: string;
  outputPath?: string;
  providerMode?: ProviderRuntimeMode;
  providerPolicy?: LiveProviderPolicy;
  extractionMode?: ExtractionMode;
  maximumExtractions?: number;
  structuredContentMode?: StructuredContentMode;
  maximumStructuredResources?: number;
  maximumDocumentResources?: number;
  sourceAdapterMode?: SourceAdapterMode;
  sourceFamilies?: ExecutableSourceFamily[];
  maximumHiringTargets?: number;
  maximumHiringBoardsPerTarget?: number;
  maximumHiringJobsPerBoard?: number;
  redditDepth?: RedditDepth;
  maximumRedditQueries?: number;
  maximumRedditSubreddits?: number;
  maximumRedditThreads?: number;
  maximumRedditThreadDrill?: number;
  githubDepth?: GitHubDepth;
  maximumGitHubQueries?: number;
  maximumGitHubRepositories?: number;
  maximumGitHubThreadDrill?: number;
  youtubeDepth?: VideoDepth;
}

const USAGE =
  "Usage: pnpm discover <request.json> [--provider-mode fixture_only|live_search] [--provider-policy free_only|balanced|paid_deep] [--extraction-mode none|selected_public_pages] [--max-extractions <count>] [--structured-content-mode none|selected_resources] [--max-structured-resources <count>] [--max-document-resources <count>] [--source-adapter-mode none|selected_sources] [--source-families hiring,community,developer,video,specialized] [--max-hiring-targets <count>] [--max-hiring-boards-per-target <count>] [--max-hiring-jobs-per-board <count>] [--reddit-depth quick|default|deep] [--reddit-max-queries <count>] [--reddit-max-subreddits <count>] [--reddit-max-threads <count>] [--reddit-max-thread-drill <count>] [--github-depth quick|default|deep] [--github-max-queries <count>] [--github-max-repositories <count>] [--github-max-thread-drill <count>] [--youtube-depth quick|default|deep] [--output <artifact.json>]";

function providerMode(value: string | undefined): ProviderRuntimeMode {
  if (value === "fixture_only" || value === "live_search") return value;
  throw new Error("--provider-mode requires fixture_only or live_search");
}

function providerPolicy(value: string | undefined): LiveProviderPolicy {
  if (value === "free_only" || value === "balanced" || value === "paid_deep") return value;
  throw new Error("--provider-policy requires free_only, balanced, or paid_deep");
}

function extractionMode(value: string | undefined): ExtractionMode {
  if (value === "none" || value === "selected_public_pages") return value;
  throw new Error("--extraction-mode requires none or selected_public_pages");
}

function structuredContentMode(value: string | undefined): StructuredContentMode {
  if (value === "none" || value === "selected_resources") return value;
  throw new Error("--structured-content-mode requires none or selected_resources");
}

function sourceAdapterMode(value: string | undefined): SourceAdapterMode {
  if (value === "none" || value === "selected_sources") return value;
  throw new Error("--source-adapter-mode requires none or selected_sources");
}

function sourceFamilies(value: string | undefined): ExecutableSourceFamily[] {
  if (!value)
    throw new Error(
      "--source-families requires hiring, community, developer, video, specialized, or a combination",
    );
  const values = [
    ...new Set(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  if (
    values.length === 0 ||
    values.some(
      (family) =>
        family !== "hiring" &&
        family !== "community" &&
        family !== "developer" &&
        family !== "video" &&
        family !== "specialized",
    )
  ) {
    throw new Error(
      "--source-families supports hiring, community, developer, video, and specialized",
    );
  }
  return values as ExecutableSourceFamily[];
}

function redditDepth(value: string | undefined): RedditDepth {
  if (value === "quick" || value === "default" || value === "deep") return value;
  throw new Error("--reddit-depth requires quick, default, or deep");
}

function githubDepth(value: string | undefined): GitHubDepth {
  if (value === "quick" || value === "default" || value === "deep") return value;
  throw new Error("--github-depth requires quick, default, or deep");
}

function youtubeDepth(value: string | undefined): VideoDepth {
  if (value === "quick" || value === "default" || value === "deep") return value;
  throw new Error("--youtube-depth requires quick, default, or deep");
}

function boundedCount(value: string | undefined, flag: string, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${flag} requires an integer from 1 to ${String(maximum)}`);
  }
  return parsed;
}

export function parseCliArguments(args: string[]): CliArguments {
  let inputPath: string | undefined;
  let outputPath: string | undefined;
  let configuredProviderMode: ProviderRuntimeMode | undefined;
  let configuredProviderPolicy: LiveProviderPolicy | undefined;
  let configuredExtractionMode: ExtractionMode | undefined;
  let configuredMaximumExtractions: number | undefined;
  let configuredStructuredContentMode: StructuredContentMode | undefined;
  let configuredMaximumStructuredResources: number | undefined;
  let configuredMaximumDocumentResources: number | undefined;
  let configuredSourceAdapterMode: SourceAdapterMode | undefined;
  let configuredSourceFamilies: ExecutableSourceFamily[] | undefined;
  let configuredMaximumHiringTargets: number | undefined;
  let configuredMaximumHiringBoardsPerTarget: number | undefined;
  let configuredMaximumHiringJobsPerBoard: number | undefined;
  let configuredRedditDepth: RedditDepth | undefined;
  let configuredMaximumRedditQueries: number | undefined;
  let configuredMaximumRedditSubreddits: number | undefined;
  let configuredMaximumRedditThreads: number | undefined;
  let configuredMaximumRedditThreadDrill: number | undefined;
  let configuredGitHubDepth: GitHubDepth | undefined;
  let configuredMaximumGitHubQueries: number | undefined;
  let configuredMaximumGitHubRepositories: number | undefined;
  let configuredMaximumGitHubThreadDrill: number | undefined;
  let configuredYoutubeDepth: VideoDepth | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--output") {
      if (outputPath !== undefined) throw new Error("--output may be specified only once");
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--output requires a file path");
      outputPath = value;
      index += 1;
      continue;
    }
    if (argument === "--provider-mode") {
      if (configuredProviderMode !== undefined)
        throw new Error("--provider-mode may be specified only once");
      configuredProviderMode = providerMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--provider-policy") {
      if (configuredProviderPolicy !== undefined)
        throw new Error("--provider-policy may be specified only once");
      configuredProviderPolicy = providerPolicy(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--extraction-mode") {
      if (configuredExtractionMode !== undefined)
        throw new Error("--extraction-mode may be specified only once");
      configuredExtractionMode = extractionMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--max-extractions") {
      if (configuredMaximumExtractions !== undefined)
        throw new Error("--max-extractions may be specified only once");
      configuredMaximumExtractions = boundedCount(args[index + 1], "--max-extractions", 100);
      index += 1;
      continue;
    }
    if (argument === "--structured-content-mode") {
      if (configuredStructuredContentMode !== undefined)
        throw new Error("--structured-content-mode may be specified only once");
      configuredStructuredContentMode = structuredContentMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--max-structured-resources") {
      if (configuredMaximumStructuredResources !== undefined)
        throw new Error("--max-structured-resources may be specified only once");
      configuredMaximumStructuredResources = boundedCount(
        args[index + 1],
        "--max-structured-resources",
        100,
      );
      index += 1;
      continue;
    }
    if (argument === "--max-document-resources") {
      if (configuredMaximumDocumentResources !== undefined)
        throw new Error("--max-document-resources may be specified only once");
      configuredMaximumDocumentResources = boundedCount(
        args[index + 1],
        "--max-document-resources",
        100,
      );
      index += 1;
      continue;
    }
    if (argument === "--source-adapter-mode") {
      if (configuredSourceAdapterMode !== undefined)
        throw new Error("--source-adapter-mode may be specified only once");
      configuredSourceAdapterMode = sourceAdapterMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--source-families") {
      if (configuredSourceFamilies !== undefined)
        throw new Error("--source-families may be specified only once");
      configuredSourceFamilies = sourceFamilies(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--max-hiring-targets") {
      if (configuredMaximumHiringTargets !== undefined)
        throw new Error("--max-hiring-targets may be specified only once");
      configuredMaximumHiringTargets = boundedCount(args[index + 1], "--max-hiring-targets", 100);
      index += 1;
      continue;
    }
    if (argument === "--max-hiring-boards-per-target") {
      if (configuredMaximumHiringBoardsPerTarget !== undefined)
        throw new Error("--max-hiring-boards-per-target may be specified only once");
      configuredMaximumHiringBoardsPerTarget = boundedCount(
        args[index + 1],
        "--max-hiring-boards-per-target",
        20,
      );
      index += 1;
      continue;
    }
    if (argument === "--max-hiring-jobs-per-board") {
      if (configuredMaximumHiringJobsPerBoard !== undefined)
        throw new Error("--max-hiring-jobs-per-board may be specified only once");
      configuredMaximumHiringJobsPerBoard = boundedCount(
        args[index + 1],
        "--max-hiring-jobs-per-board",
        1_000,
      );
      index += 1;
      continue;
    }
    if (argument === "--reddit-depth") {
      if (configuredRedditDepth !== undefined)
        throw new Error("--reddit-depth may be specified only once");
      configuredRedditDepth = redditDepth(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--reddit-max-queries") {
      if (configuredMaximumRedditQueries !== undefined)
        throw new Error("--reddit-max-queries may be specified only once");
      configuredMaximumRedditQueries = boundedCount(args[index + 1], "--reddit-max-queries", 8);
      index += 1;
      continue;
    }
    if (argument === "--reddit-max-subreddits") {
      if (configuredMaximumRedditSubreddits !== undefined)
        throw new Error("--reddit-max-subreddits may be specified only once");
      configuredMaximumRedditSubreddits = boundedCount(
        args[index + 1],
        "--reddit-max-subreddits",
        20,
      );
      index += 1;
      continue;
    }
    if (argument === "--reddit-max-threads") {
      if (configuredMaximumRedditThreads !== undefined)
        throw new Error("--reddit-max-threads may be specified only once");
      configuredMaximumRedditThreads = boundedCount(args[index + 1], "--reddit-max-threads", 200);
      index += 1;
      continue;
    }
    if (argument === "--reddit-max-thread-drill") {
      if (configuredMaximumRedditThreadDrill !== undefined)
        throw new Error("--reddit-max-thread-drill may be specified only once");
      configuredMaximumRedditThreadDrill = boundedCount(
        args[index + 1],
        "--reddit-max-thread-drill",
        20,
      );
      index += 1;
      continue;
    }
    if (argument === "--github-depth") {
      if (configuredGitHubDepth !== undefined)
        throw new Error("--github-depth may be specified only once");
      configuredGitHubDepth = githubDepth(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--github-max-queries") {
      if (configuredMaximumGitHubQueries !== undefined)
        throw new Error("--github-max-queries may be specified only once");
      configuredMaximumGitHubQueries = boundedCount(args[index + 1], "--github-max-queries", 8);
      index += 1;
      continue;
    }
    if (argument === "--github-max-repositories") {
      if (configuredMaximumGitHubRepositories !== undefined)
        throw new Error("--github-max-repositories may be specified only once");
      configuredMaximumGitHubRepositories = boundedCount(
        args[index + 1],
        "--github-max-repositories",
        15,
      );
      index += 1;
      continue;
    }
    if (argument === "--github-max-thread-drill") {
      if (configuredMaximumGitHubThreadDrill !== undefined)
        throw new Error("--github-max-thread-drill may be specified only once");
      configuredMaximumGitHubThreadDrill = boundedCount(
        args[index + 1],
        "--github-max-thread-drill",
        8,
      );
      index += 1;
      continue;
    }
    if (argument === "--youtube-depth") {
      if (configuredYoutubeDepth !== undefined)
        throw new Error("--youtube-depth may be specified only once");
      configuredYoutubeDepth = youtubeDepth(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument?.startsWith("--")) throw new Error(`Unknown option: ${argument}`);
    if (!argument) continue;
    if (inputPath !== undefined) throw new Error(USAGE);
    inputPath = argument;
  }

  if (!inputPath) throw new Error(USAGE);
  if (configuredProviderPolicy !== undefined && configuredProviderMode !== "live_search") {
    throw new Error("--provider-policy requires --provider-mode live_search");
  }
  if (
    configuredMaximumExtractions !== undefined &&
    configuredExtractionMode !== "selected_public_pages"
  ) {
    throw new Error("--max-extractions requires --extraction-mode selected_public_pages");
  }
  if (
    configuredStructuredContentMode === "selected_resources" &&
    configuredExtractionMode !== "selected_public_pages"
  ) {
    throw new Error(
      "STRUCTURED_CONTENT_REQUIRES_EXTRACTION: selected_resources requires --extraction-mode selected_public_pages",
    );
  }
  if (
    (configuredMaximumStructuredResources !== undefined ||
      configuredMaximumDocumentResources !== undefined) &&
    configuredStructuredContentMode !== "selected_resources"
  ) {
    throw new Error(
      "Structured resource limits require --structured-content-mode selected_resources",
    );
  }
  if (
    configuredMaximumStructuredResources !== undefined &&
    configuredMaximumDocumentResources !== undefined &&
    configuredMaximumDocumentResources > configuredMaximumStructuredResources
  ) {
    throw new Error("--max-document-resources cannot exceed --max-structured-resources");
  }
  if (
    configuredSourceAdapterMode === "selected_sources" &&
    configuredSourceFamilies === undefined
  ) {
    throw new Error(
      "selected_sources requires --source-families hiring, community, developer, or a combination",
    );
  }
  if (
    configuredSourceFamilies !== undefined &&
    configuredSourceAdapterMode !== "selected_sources"
  ) {
    throw new Error("--source-families requires --source-adapter-mode selected_sources");
  }
  if (
    (configuredMaximumHiringTargets !== undefined ||
      configuredMaximumHiringBoardsPerTarget !== undefined ||
      configuredMaximumHiringJobsPerBoard !== undefined) &&
    configuredSourceAdapterMode !== "selected_sources"
  ) {
    throw new Error("Hiring limits require --source-adapter-mode selected_sources");
  }
  if (
    (configuredRedditDepth !== undefined ||
      configuredMaximumRedditQueries !== undefined ||
      configuredMaximumRedditSubreddits !== undefined ||
      configuredMaximumRedditThreads !== undefined ||
      configuredMaximumRedditThreadDrill !== undefined) &&
    (configuredSourceAdapterMode !== "selected_sources" ||
      configuredSourceFamilies?.includes("community") !== true)
  ) {
    throw new Error(
      "Reddit options require --source-adapter-mode selected_sources and --source-families community",
    );
  }
  if (
    (configuredGitHubDepth !== undefined ||
      configuredMaximumGitHubQueries !== undefined ||
      configuredMaximumGitHubRepositories !== undefined ||
      configuredMaximumGitHubThreadDrill !== undefined) &&
    (configuredSourceAdapterMode !== "selected_sources" ||
      configuredSourceFamilies?.includes("developer") !== true)
  ) {
    throw new Error(
      "GitHub options require --source-adapter-mode selected_sources and --source-families developer",
    );
  }
  if (
    configuredYoutubeDepth !== undefined &&
    (configuredSourceAdapterMode !== "selected_sources" ||
      configuredSourceFamilies?.includes("video") !== true)
  ) {
    throw new Error(
      "YouTube options require --source-adapter-mode selected_sources and --source-families video",
    );
  }

  return {
    inputPath,
    ...(outputPath === undefined ? {} : { outputPath }),
    ...(configuredProviderMode === undefined ? {} : { providerMode: configuredProviderMode }),
    ...(configuredProviderPolicy === undefined ? {} : { providerPolicy: configuredProviderPolicy }),
    ...(configuredExtractionMode === undefined ? {} : { extractionMode: configuredExtractionMode }),
    ...(configuredMaximumExtractions === undefined
      ? {}
      : { maximumExtractions: configuredMaximumExtractions }),
    ...(configuredStructuredContentMode === undefined
      ? {}
      : { structuredContentMode: configuredStructuredContentMode }),
    ...(configuredMaximumStructuredResources === undefined
      ? {}
      : { maximumStructuredResources: configuredMaximumStructuredResources }),
    ...(configuredMaximumDocumentResources === undefined
      ? {}
      : { maximumDocumentResources: configuredMaximumDocumentResources }),
    ...(configuredSourceAdapterMode === undefined
      ? {}
      : { sourceAdapterMode: configuredSourceAdapterMode }),
    ...(configuredSourceFamilies === undefined ? {} : { sourceFamilies: configuredSourceFamilies }),
    ...(configuredMaximumHiringTargets === undefined
      ? {}
      : { maximumHiringTargets: configuredMaximumHiringTargets }),
    ...(configuredMaximumHiringBoardsPerTarget === undefined
      ? {}
      : { maximumHiringBoardsPerTarget: configuredMaximumHiringBoardsPerTarget }),
    ...(configuredMaximumHiringJobsPerBoard === undefined
      ? {}
      : { maximumHiringJobsPerBoard: configuredMaximumHiringJobsPerBoard }),
    ...(configuredRedditDepth === undefined ? {} : { redditDepth: configuredRedditDepth }),
    ...(configuredMaximumRedditQueries === undefined
      ? {}
      : { maximumRedditQueries: configuredMaximumRedditQueries }),
    ...(configuredMaximumRedditSubreddits === undefined
      ? {}
      : { maximumRedditSubreddits: configuredMaximumRedditSubreddits }),
    ...(configuredMaximumRedditThreads === undefined
      ? {}
      : { maximumRedditThreads: configuredMaximumRedditThreads }),
    ...(configuredMaximumRedditThreadDrill === undefined
      ? {}
      : { maximumRedditThreadDrill: configuredMaximumRedditThreadDrill }),
    ...(configuredGitHubDepth === undefined ? {} : { githubDepth: configuredGitHubDepth }),
    ...(configuredMaximumGitHubQueries === undefined
      ? {}
      : { maximumGitHubQueries: configuredMaximumGitHubQueries }),
    ...(configuredMaximumGitHubRepositories === undefined
      ? {}
      : { maximumGitHubRepositories: configuredMaximumGitHubRepositories }),
    ...(configuredMaximumGitHubThreadDrill === undefined
      ? {}
      : { maximumGitHubThreadDrill: configuredMaximumGitHubThreadDrill }),
    ...(configuredYoutubeDepth === undefined ? {} : { youtubeDepth: configuredYoutubeDepth }),
  };
}
