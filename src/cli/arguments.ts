import type { LiveProviderPolicy, ProviderRuntimeMode } from "../config/index.js";
import type { ExtractionMode, StructuredContentMode } from "../extraction/index.js";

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
}

const USAGE =
  "Usage: pnpm discover <request.json> [--provider-mode fixture_only|live_search] [--provider-policy free_only|balanced|paid_deep] [--extraction-mode none|selected_public_pages] [--max-extractions <count>] [--structured-content-mode none|selected_resources] [--max-structured-resources <count>] [--max-document-resources <count>] [--output <artifact.json>]";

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

function positiveCount(value: string | undefined, flag: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error(`${flag} requires an integer from 1 to 100`);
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
      if (configuredProviderMode !== undefined) {
        throw new Error("--provider-mode may be specified only once");
      }
      configuredProviderMode = providerMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--provider-policy") {
      if (configuredProviderPolicy !== undefined) {
        throw new Error("--provider-policy may be specified only once");
      }
      configuredProviderPolicy = providerPolicy(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--extraction-mode") {
      if (configuredExtractionMode !== undefined) {
        throw new Error("--extraction-mode may be specified only once");
      }
      configuredExtractionMode = extractionMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--max-extractions") {
      if (configuredMaximumExtractions !== undefined) {
        throw new Error("--max-extractions may be specified only once");
      }
      configuredMaximumExtractions = positiveCount(args[index + 1], "--max-extractions");
      index += 1;
      continue;
    }
    if (argument === "--structured-content-mode") {
      if (configuredStructuredContentMode !== undefined) {
        throw new Error("--structured-content-mode may be specified only once");
      }
      configuredStructuredContentMode = structuredContentMode(args[index + 1]);
      index += 1;
      continue;
    }
    if (argument === "--max-structured-resources") {
      if (configuredMaximumStructuredResources !== undefined) {
        throw new Error("--max-structured-resources may be specified only once");
      }
      configuredMaximumStructuredResources = positiveCount(
        args[index + 1],
        "--max-structured-resources",
      );
      index += 1;
      continue;
    }
    if (argument === "--max-document-resources") {
      if (configuredMaximumDocumentResources !== undefined) {
        throw new Error("--max-document-resources may be specified only once");
      }
      configuredMaximumDocumentResources = positiveCount(
        args[index + 1],
        "--max-document-resources",
      );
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
  };
}
