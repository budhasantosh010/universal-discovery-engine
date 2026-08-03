import { parse } from "node-html-parser";
import { ProviderError } from "../provider-error.js";
import { cleanHtmlText, type ParsedHtmlSearchResult } from "../free-search/index.js";
import { duckDuckGoChallengeDetected } from "./duckduckgo-challenge-detector.js";
import { unwrapDuckDuckGoUrl } from "./duckduckgo-url-unwrapper.js";

export function parseDuckDuckGoHtml(html: string): ParsedHtmlSearchResult[] {
  if (duckDuckGoChallengeDetected(html)) {
    throw new ProviderError(
      "DDG_CHALLENGE_DETECTED",
      "DuckDuckGo returned an automated-query challenge page.",
      "duckduckgo_html_search",
    );
  }
  let root;
  try {
    root = parse(html);
  } catch {
    throw new ProviderError(
      "DDG_INVALID_HTML",
      "DuckDuckGo returned HTML that could not be parsed.",
      "duckduckgo_html_search",
    );
  }
  for (const node of root.querySelectorAll("script, style")) node.remove();
  const results: ParsedHtmlSearchResult[] = [];
  for (const result of root.querySelectorAll(".result")) {
    const classes = result.getAttribute("class") ?? "";
    if (/\bresult--ad\b|\bad\b/i.test(classes)) continue;
    const anchor = result.querySelector(
      "a.result__a, h2.result__title a, a[data-testid='result-title-a']",
    );
    if (!anchor) continue;
    const title = cleanHtmlText(anchor.textContent);
    const url = unwrapDuckDuckGoUrl(anchor.getAttribute("href") ?? "");
    if (!title || !url) continue;
    const snippetNode = result.querySelector(
      ".result__snippet, [data-result='snippet'], .result-snippet",
    );
    const snippet = cleanHtmlText(snippetNode?.textContent);
    results.push({ title, url, ...(snippet === undefined ? {} : { snippet }) });
  }
  if (results.length > 0) return results;
  const text = cleanHtmlText(root.textContent)?.toLowerCase() ?? "";
  if (
    root.querySelector("form") !== null &&
    (text.includes("no results") || html.toLowerCase().includes("duckduckgo"))
  ) {
    return [];
  }
  throw new ProviderError(
    "DDG_SCHEMA_DRIFT",
    "DuckDuckGo returned HTML without a recognized organic-result structure.",
    "duckduckgo_html_search",
  );
}
