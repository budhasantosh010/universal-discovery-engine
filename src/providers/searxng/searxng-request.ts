import type { SearchExecutionPlanV1 } from "../../contracts/index.js";

export function createSearxngSearchUrl(baseUrl: string, plan: SearchExecutionPlanV1): string {
  const url = new URL("search", `${baseUrl.replace(/\/$/, "")}/`);
  url.searchParams.set("q", plan.query);
  url.searchParams.set("format", "json");
  const language = plan.languages?.find((entry) => entry.trim().length > 0);
  if (language) url.searchParams.set("language", language);
  return url.toString();
}
