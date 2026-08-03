import type { LiveProviderPolicy, ProviderRuntimeMode } from "../config/index.js";

export interface CliArguments {
  inputPath: string;
  outputPath?: string;
  providerMode?: ProviderRuntimeMode;
  providerPolicy?: LiveProviderPolicy;
}

const USAGE =
  "Usage: pnpm discover <request.json> [--provider-mode fixture_only|live_search] [--provider-policy free_only|balanced|paid_deep] [--output <artifact.json>]";

function providerMode(value: string | undefined): ProviderRuntimeMode {
  if (value === "fixture_only" || value === "live_search") return value;
  throw new Error("--provider-mode requires fixture_only or live_search");
}

function providerPolicy(value: string | undefined): LiveProviderPolicy {
  if (value === "free_only" || value === "balanced" || value === "paid_deep") return value;
  throw new Error("--provider-policy requires free_only, balanced, or paid_deep");
}

export function parseCliArguments(args: string[]): CliArguments {
  let inputPath: string | undefined;
  let outputPath: string | undefined;
  let configuredProviderMode: ProviderRuntimeMode | undefined;
  let configuredProviderPolicy: LiveProviderPolicy | undefined;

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
    if (argument?.startsWith("--")) throw new Error(`Unknown option: ${argument}`);
    if (!argument) continue;
    if (inputPath !== undefined) throw new Error(USAGE);
    inputPath = argument;
  }

  if (!inputPath) throw new Error(USAGE);
  if (configuredProviderPolicy !== undefined && configuredProviderMode !== "live_search") {
    throw new Error("--provider-policy requires --provider-mode live_search");
  }
  return {
    inputPath,
    ...(outputPath === undefined ? {} : { outputPath }),
    ...(configuredProviderMode === undefined ? {} : { providerMode: configuredProviderMode }),
    ...(configuredProviderPolicy === undefined ? {} : { providerPolicy: configuredProviderPolicy }),
  };
}
