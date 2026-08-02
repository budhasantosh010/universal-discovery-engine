import type { ProviderRuntimeMode } from "../config/index.js";

export interface CliArguments {
  inputPath: string;
  outputPath?: string;
  providerMode?: ProviderRuntimeMode;
}

const USAGE =
  "Usage: pnpm discover <request.json> [--provider-mode fixture_only|live_search] [--output <artifact.json>]";

function providerMode(value: string | undefined): ProviderRuntimeMode {
  if (value === "fixture_only" || value === "live_search") return value;
  throw new Error("--provider-mode requires fixture_only or live_search");
}

export function parseCliArguments(args: string[]): CliArguments {
  let inputPath: string | undefined;
  let outputPath: string | undefined;
  let configuredProviderMode: ProviderRuntimeMode | undefined;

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
    if (argument?.startsWith("--")) throw new Error(`Unknown option: ${argument}`);
    if (!argument) continue;
    if (inputPath !== undefined) throw new Error(USAGE);
    inputPath = argument;
  }

  if (!inputPath) throw new Error(USAGE);
  return {
    inputPath,
    ...(outputPath === undefined ? {} : { outputPath }),
    ...(configuredProviderMode === undefined ? {} : { providerMode: configuredProviderMode }),
  };
}
