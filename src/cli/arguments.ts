export interface CliArguments {
  inputPath: string;
  outputPath?: string;
}

export function parseCliArguments(args: string[]): CliArguments {
  const inputPath = args[0];
  if (!inputPath || inputPath.startsWith("--")) {
    throw new Error("Usage: pnpm discover <request.json> [--output <artifact.json>]");
  }
  const outputIndex = args.indexOf("--output");
  if (outputIndex === -1) return { inputPath };
  const outputPath = args[outputIndex + 1];
  if (!outputPath) throw new Error("--output requires a file path");
  if (args.length > outputIndex + 2) throw new Error("Unexpected arguments after output path");
  return { inputPath, outputPath };
}
