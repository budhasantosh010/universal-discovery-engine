import type { RobotsFailurePolicy } from "../config/index.js";
import { ExtractionError } from "./extraction-error.js";

export type RobotsDecision =
  "allowed" | "disallowed" | "unavailable_allowed_with_warning" | "not_checked";

export interface RobotsFetchResult {
  statusCode: number;
  body: string;
}

interface RobotsRule {
  directive: "allow" | "disallow";
  path: string;
}

function parseGroups(text: string): Array<{ agents: string[]; rules: RobotsRule[] }> {
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = [];
  let current: { agents: string[]; rules: RobotsRule[] } | undefined;
  let sawRule = false;
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.replace(/#.*$/u, "").trim();
    if (line.length === 0) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (current === undefined || sawRule) {
        current = { agents: [], rules: [] };
        groups.push(current);
        sawRule = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if ((key === "allow" || key === "disallow") && current !== undefined) {
      sawRule = true;
      current.rules.push({ directive: key, path: value });
    }
  }
  return groups;
}

function matchingRules(text: string, userAgent: string): RobotsRule[] {
  const normalizedAgent = userAgent.toLowerCase().split("/")[0] ?? userAgent.toLowerCase();
  const groups = parseGroups(text);
  const specific = groups.filter((group) =>
    group.agents.some((agent) => agent !== "*" && normalizedAgent.includes(agent)),
  );
  const selected =
    specific.length > 0 ? specific : groups.filter((group) => group.agents.includes("*"));
  return selected.flatMap((group) => group.rules);
}

export function robotsAllows(text: string, userAgent: string, pathAndQuery: string): boolean {
  const candidates = matchingRules(text, userAgent)
    .filter((rule) => rule.path.length > 0 && pathAndQuery.startsWith(rule.path))
    .sort(
      (left, right) =>
        right.path.length - left.path.length || (left.directive === "allow" ? -1 : 1),
    );
  return candidates[0]?.directive !== "disallow";
}

export class RobotsClient {
  readonly #cache = new Map<string, Promise<{ decision: RobotsDecision; warning?: string }>>();

  constructor(
    private readonly userAgent: string,
    private readonly failurePolicy: RobotsFailurePolicy,
  ) {}

  async decision(
    pageUrl: URL,
    fetchRobots: (robotsUrl: string, signal?: AbortSignal) => Promise<RobotsFetchResult>,
    signal?: AbortSignal,
  ): Promise<{ decision: RobotsDecision; warning?: string }> {
    const origin = pageUrl.origin;
    let cached = this.#cache.get(origin);
    if (cached === undefined) {
      cached = this.#load(origin, pageUrl, fetchRobots, signal);
      this.#cache.set(origin, cached);
    }
    return await cached;
  }

  async #load(
    origin: string,
    pageUrl: URL,
    fetchRobots: (robotsUrl: string, signal?: AbortSignal) => Promise<RobotsFetchResult>,
    signal?: AbortSignal,
  ): Promise<{ decision: RobotsDecision; warning?: string }> {
    try {
      const robots = await fetchRobots(`${origin}/robots.txt`, signal);
      if (robots.statusCode === 404) return { decision: "allowed" };
      if (robots.statusCode < 200 || robots.statusCode >= 300) {
        throw new ExtractionError("EXTRACTION_HTTP_ERROR", "robots.txt was unavailable.");
      }
      return robotsAllows(robots.body, this.userAgent, `${pageUrl.pathname}${pageUrl.search}`)
        ? { decision: "allowed" }
        : { decision: "disallowed" };
    } catch (error) {
      if (error instanceof ExtractionError && error.code === "EXTRACTION_CANCELLED") throw error;
      if (this.failurePolicy === "deny") return { decision: "disallowed" };
      return {
        decision: "unavailable_allowed_with_warning",
        warning:
          "robots.txt was unavailable; the configured policy allowed one public-page request with a warning.",
      };
    }
  }
}
