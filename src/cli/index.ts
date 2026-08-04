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
