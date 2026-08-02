import type { SearchExecutionPlanV1 } from "../../contracts/index.js";

export interface TavilySearchRequestBody {
  query: string;
  search_depth: "basic";
  topic: "general";
  max_results: number;
  include_answer: false;
  include_raw_content: false;
  include_images: false;
  auto_parameters: false;
  include_usage: true;
  country?: string;
}

function explicitTavilyCountry(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^[A-Za-z]{2}$/.test(trimmed)) {
    const displayName = new Intl.DisplayNames(["en"], { type: "region" }).of(trimmed.toUpperCase());
    return displayName?.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function createTavilySearchRequest(
  plan: SearchExecutionPlanV1,
  maximumResults: number,
): TavilySearchRequestBody {
  const country = explicitTavilyCountry(plan.geography?.country);
  return {
    query: plan.query,
    search_depth: "basic",
    topic: "general",
    max_results: Math.min(plan.maximumResults, maximumResults),
    include_answer: false,
    include_raw_content: false,
    include_images: false,
    auto_parameters: false,
    include_usage: true,
    ...(country === undefined || country.length === 0 ? {} : { country }),
  };
}
