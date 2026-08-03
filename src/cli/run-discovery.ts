import {
  parseLiveProviderConfiguration,
  publicConfigurationFingerprint,
  type LiveProviderPolicy,
  type ProviderRuntimeMode,
} from "../config/index.js";
import { DiscoveryRequestV1Schema, type DiscoveryRequestV1 } from "../contracts/index.js";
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

  if (mode !== "live_search") {
    return {
      result,
      outputPath: resolvedOutput,
      providerMode: mode,
      providerPolicy: configuration.policy,
    };
  }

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
  return {
    result,
    outputPath: resolvedOutput,
    providerMode: mode,
    providerPolicy: configuration.policy,
    telemetryPath: resolvedTelemetry,
    telemetry,
    policyTracePath: resolvedPolicyTrace,
    policyTrace: result.policyTrace,
  };
}
