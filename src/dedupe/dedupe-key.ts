import type { NormalizedDiscoveryResultV2 } from "../contracts/index.js";

function normalized(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function dedupeKeys(result: NormalizedDiscoveryResultV2): string[] {
  const keys = [`url:${result.url}`];
  if (result.domain) keys.push(`domain-title:${result.domain}:${normalized(result.title)}`);
  keys.push(`title-snippet:${normalized(result.title)}:${normalized(result.snippet).slice(0, 80)}`);
  return keys;
}
