import { validHttpUrl } from "../free-search/index.js";

const INTERNAL_HOSTS = new Set(["duckduckgo.com", "html.duckduckgo.com", "www.duckduckgo.com"]);

export function unwrapDuckDuckGoUrl(value: string): string | undefined {
  const candidate = value.startsWith("//") ? `https:${value}` : value;
  let parsed: URL;
  try {
    parsed = new URL(candidate, "https://html.duckduckgo.com/");
  } catch {
    return undefined;
  }
  if (INTERNAL_HOSTS.has(parsed.hostname.toLowerCase()) && parsed.pathname === "/l/") {
    const target = parsed.searchParams.get("uddg");
    return target ? validHttpUrl(target) : undefined;
  }
  if (INTERNAL_HOSTS.has(parsed.hostname.toLowerCase())) return undefined;
  return validHttpUrl(parsed.toString());
}
