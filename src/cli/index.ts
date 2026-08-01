#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { parseCliArguments } from "./arguments.js";
import { ExitCode } from "./exit-codes.js";
import { formatDiscoverySummary } from "./print-summary.js";
import { runDiscoveryFromFile } from "./run-discovery.js";

export async function main(args: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseCliArguments(args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return ExitCode.invalidArguments;
  }

  try {
    const { result, outputPath } = await runDiscoveryFromFile(parsed.inputPath, parsed.outputPath);
    console.log(formatDiscoverySummary(result, outputPath));
    return ExitCode.success;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return ExitCode.executionFailure;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2));
}
