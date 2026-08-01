import { resolve } from "node:path";
import { createDefaultFixtureContext, runDiscovery } from "../runner/index.js";
import { readRequestFile } from "./read-request.js";
import { writeArtifactAtomically } from "./write-artifact.js";

function defaultOutputPath(inputPath: string): string {
  const filename =
    inputPath
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/\.json$/i, "") ?? "discovery";
  return resolve("outputs", `${filename}.search-results.v2.json`);
}

export async function runDiscoveryFromFile(inputPath: string, outputPath?: string) {
  const request = await readRequestFile(inputPath);
  const result = await runDiscovery(request, createDefaultFixtureContext());
  const resolvedOutput = resolve(outputPath ?? defaultOutputPath(inputPath));
  await writeArtifactAtomically(resolvedOutput, result.artifact);
  return { result, outputPath: resolvedOutput };
}
