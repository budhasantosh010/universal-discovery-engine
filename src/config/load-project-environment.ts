import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function unquote(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function loadProjectEnvironment(
  input: {
    projectRoot?: string;
    environment?: NodeJS.ProcessEnv;
  } = {},
): NodeJS.ProcessEnv {
  const environment = input.environment ?? process.env;
  const path = resolve(input.projectRoot ?? process.cwd(), ".env.local");
  if (!existsSync(path)) return environment;

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    const configured = unquote(trimmed.slice(separator + 1).trim());
    if (environment[name] === undefined) environment[name] = configured;
  }
  return environment;
}
