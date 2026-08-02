import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import { ProviderError } from "../provider-error.js";

export function validateBraveQuery(query: string): void {
  const trimmed = query.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (trimmed.length === 0 || trimmed.length > 400 || words.length > 50) {
    throw new ProviderError(
      "BRAVE_QUERY_INVALID",
      "Brave queries must be non-empty, no longer than 400 characters, and no longer than 50 words.",
      "brave_web_search",
    );
  }
}

export function createBraveSearchUrl(plan: SearchExecutionPlanV1, maximumResults: number): string {
  validateBraveQuery(plan.query);
  const parameters = new URLSearchParams({
    q: plan.query,
    count: String(Math.min(plan.maximumResults, maximumResults, 20)),
    safesearch: "moderate",
  });
  const country = plan.geography?.country?.trim();
  if (country && /^[A-Za-z]{2}$/.test(country)) parameters.set("country", country.toUpperCase());
  const language = plan.languages?.[0]?.trim();
  if (language && /^[A-Za-z]{2,5}$/.test(language)) {
    parameters.set("search_lang", language.toLowerCase());
  }
  return `https://api.search.brave.com/res/v1/web/search?${parameters.toString()}`;
}
