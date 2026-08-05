import {
  parseLiveProviderConfiguration,
  publicConfigurationFingerprint,
  type LiveProviderPolicy,
  type ProviderRuntimeMode,
} from "../config/index.js";
import { DiscoveryRequestV1Schema, type DiscoveryRequestV1 } from "../contracts/index.js";
import {
  parseExtractionConfiguration,
  parseStructuredContentConfiguration,
  runSelectedPublicPageExtraction,
  runSelectedStructuredContentParsing,
  type ExtractionMode,
  type ExtractionRunnerDependencies,
  type StructuredContentMode,
  type StructuredContentRunnerDependencies,
} from "../extraction/index.js";
import {
  LiveProviderRunTelemetryV1Schema,
  summarizeLiveProviderUsage,
} from "../execution/index.js";
import {
  createDefaultFixtureContext,
  createLiveDiscoveryContext,
  runDiscovery,
} from "../runner/index.js";
import { resolve } from "node:path";
import { readRequestFile } from "./read-request.js";
import { writeArtifactAtomically } from "./write-artifact.js";
import { writeJsonAtomically } from "./write-json-atomically.js";

function defaultOutputPath(inputPath: string): string {
  const filename =
    inputPath
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/\.json$/i, "") ?? "discovery";
  return resolve("outputs", `${filename}.search-results.v2.json`);
}

export function telemetryOutputPath(outputPath: string): string {
  if (/\.search-results\.v2\.json$/i.test(outputPath)) {
    return outputPath.replace(/\.search-results\.v2\.json$/i, ".provider-executions.v1.json");
  }
  return `${outputPath}.provider-executions.v1.json`;
}

export function policyTraceOutputPath(outputPath: string): string {
  return `${outputPath}.provider-policy-trace.v1.json`;
}

function companionOutputPath(outputPath: string, fileName: string): string {
  return /search-results\.v2\.json$/i.test(outputPath)
    ? outputPath.replace(/search-results\.v2\.json$/i, fileName)
    : `${outputPath}.${fileName}`;
}

export function crawlFrontierOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "crawl-frontier.v1.json");
}

export function extractedContentOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "extracted-content.v1.json");
}

export function extractionTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "extraction-run-telemetry.v1.json");
}

export function structuredContentOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "structured-content.v1.json");
}

export function contentParseTelemetryOutputPath(outputPath: string): string {
  return companionOutputPath(outputPath, "content-parse-telemetry.v1.json");
}

function liveRequest(input: unknown, policy: LiveProviderPolicy): DiscoveryRequestV1 {
  const request = DiscoveryRequestV1Schema.parse(input);
  return DiscoveryRequestV1Schema.parse({
    ...request,
    discoveryMode: policy,
    providerPreference:
      policy === "free_only" ? "free_first" : policy === "paid_deep" ? "paid_only" : "paid_allowed",
  });
}

export interface RunDiscoveryFromFileOptions {
  providerMode?: ProviderRuntimeMode;
  providerPolicy?: LiveProviderPolicy;
  extractionMode?: ExtractionMode;
  maximumExtractions?: number;
  extractionDependencies?: ExtractionRunnerDependencies;
  structuredContentMode?: StructuredContentMode;
  maximumStructuredResources?: number;
  maximumDocumentResources?: number;
  structuredDependencies?: StructuredContentRunnerDependencies;
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export async function runDiscoveryFromFile(
  inputPath: string,
  outputPath?: string,
  options: RunDiscoveryFromFileOptions = {},
) {
  const mode = options.providerMode ?? "fixture_only";
  const environment = options.environment ?? process.env;
  const configuration = parseLiveProviderConfiguration(environment, mode, options.providerPolicy);
  const extractionConfiguration = parseExtractionConfiguration(
    environment,
    options.extractionMode,
    options.maximumExtractions,
  );
  const structuredConfiguration = parseStructuredContentConfiguration(
    environment,
    options.structuredContentMode,
    options.maximumStructuredResources,
    options.maximumDocumentResources,
  );
  if (
    structuredConfiguration.mode === "selected_resources" &&
    extractionConfiguration.mode !== "selected_public_pages"
  ) {
    throw new Error(
      "STRUCTURED_CONTENT_REQUIRES_EXTRACTION: selected_resources requires selected_public_pages extraction.",
    );
  }
  const untrustedRequest = await readRequestFile(inputPath);
  const request =
    mode === "live_search" ? liveRequest(untrustedRequest, configuration.policy) : untrustedRequest;
  const context =
    mode === "live_search"
      ? createLiveDiscoveryContext(configuration)
      : createDefaultFixtureContext();
  if (options.signal !== undefined) context.signal = options.signal;

  const result = await runDiscovery(request, context);
  const resolvedOutput = resolve(outputPath ?? defaultOutputPath(inputPath));
  await writeArtifactAtomically(resolvedOutput, result.artifact);

  let liveArtifacts:
    | {
        telemetryPath: string;
        telemetry: ReturnType<typeof LiveProviderRunTelemetryV1Schema.parse>;
        policyTracePath: string;
        policyTrace: NonNullable<typeof result.policyTrace>;
      }
    | undefined;

  if (mode === "live_search") {
    if (context.liveBudget === undefined) {
      throw new Error("Live discovery completed without an initialized provider budget.");
    }
    const telemetry = LiveProviderRunTelemetryV1Schema.parse({
      schemaVersion: "1.0",
      artifactKind: "live_provider_run_telemetry.v1",
      requestId: result.artifact.requestId,
      providerMode: mode,
      configurationFingerprint: publicConfigurationFingerprint(configuration),
      generatedAt: context.clock.now(),
      providerExecutions: result.providerExecutions,
      budget: context.liveBudget.snapshot(),
      usage: summarizeLiveProviderUsage(result.providerExecutions),
      warnings: result.artifact.warnings,
    });
    const resolvedTelemetry = telemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(resolvedTelemetry, telemetry);

    if (result.policyTrace === undefined) {
      throw new Error("Live discovery completed without a provider policy trace.");
    }
    const resolvedPolicyTrace = policyTraceOutputPath(resolvedOutput);
    await writeJsonAtomically(resolvedPolicyTrace, result.policyTrace);
    liveArtifacts = {
      telemetryPath: resolvedTelemetry,
      telemetry,
      policyTracePath: resolvedPolicyTrace,
      policyTrace: result.policyTrace,
    };
  }

  let extractionArtifacts:
    | {
        extractionMode: "selected_public_pages";
        frontierPath: string;
        extractedContentPath: string;
        extractionTelemetryPath: string;
        extraction: Awaited<ReturnType<typeof runSelectedPublicPageExtraction>>;
      }
    | undefined;

  if (extractionConfiguration.mode === "selected_public_pages") {
    const extraction = await runSelectedPublicPageExtraction(
      result.artifact,
      extractionConfiguration,
      {
        ...(options.extractionDependencies ?? {}),
        allowStructuredDocuments:
          structuredConfiguration.mode === "selected_resources" ||
          options.extractionDependencies?.allowStructuredDocuments === true,
      },
      options.signal,
    );
    const frontierPath = crawlFrontierOutputPath(resolvedOutput);
    const extractedContentPath = extractedContentOutputPath(resolvedOutput);
    const extractionTelemetryPath = extractionTelemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(frontierPath, extraction.frontier);
    await writeJsonAtomically(extractedContentPath, extraction.extractedContent);
    await writeJsonAtomically(extractionTelemetryPath, extraction.telemetry);
    extractionArtifacts = {
      extractionMode: "selected_public_pages",
      frontierPath,
      extractedContentPath,
      extractionTelemetryPath,
      extraction,
    };
  }

  let structuredArtifacts:
    | {
        structuredContentMode: "selected_resources";
        structuredContentPath: string;
        contentParseTelemetryPath: string;
        structured: Awaited<ReturnType<typeof runSelectedStructuredContentParsing>>;
      }
    | undefined;

  if (structuredConfiguration.mode === "selected_resources") {
    if (extractionArtifacts === undefined) {
      throw new Error(
        "STRUCTURED_CONTENT_REQUIRES_EXTRACTION: no validated extraction artifacts were available.",
      );
    }
    const structured = await runSelectedStructuredContentParsing(
      result.artifact,
      extractionArtifacts.extraction.frontier,
      extractionArtifacts.extraction.extractedContent,
      extractionConfiguration,
      structuredConfiguration,
      options.structuredDependencies,
      options.signal,
    );
    const structuredContentPath = structuredContentOutputPath(resolvedOutput);
    const contentParseTelemetryPath = contentParseTelemetryOutputPath(resolvedOutput);
    await writeJsonAtomically(structuredContentPath, structured.structuredContent);
    await writeJsonAtomically(contentParseTelemetryPath, structured.telemetry);
    structuredArtifacts = {
      structuredContentMode: "selected_resources",
      structuredContentPath,
      contentParseTelemetryPath,
      structured,
    };
  }

  return {
    result,
    outputPath: resolvedOutput,
    providerMode: mode,
    providerPolicy: configuration.policy,
    extractionMode: extractionConfiguration.mode,
    structuredContentMode: structuredConfiguration.mode,
    ...(liveArtifacts ?? {}),
    ...(extractionArtifacts ?? {}),
    ...(structuredArtifacts ?? {}),
  };
}
