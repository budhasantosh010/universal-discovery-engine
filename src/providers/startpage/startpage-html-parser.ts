import { parse, type HTMLElement } from "node-html-parser";
import { cleanHtmlText, validHttpUrl, type ParsedHtmlSearchResult } from "../free-search/index.js";
import { ProviderError } from "../provider-error.js";
import { startpageChallengeDetected } from "./startpage-challenge-detector.js";

function resultContainer(anchor: HTMLElement): HTMLElement | undefined {
  let current: HTMLElement | null =
    anchor.parentNode instanceof Object && "querySelector" in anchor.parentNode
      ? anchor.parentNode
      : null;
  for (let depth = 0; depth < 6 && current !== null; depth += 1) {
    const classes = current.getAttribute("class") ?? "";
    if (/result/i.test(classes)) return current;
    current =
      current.parentNode instanceof Object && "querySelector" in current.parentNode
        ? current.parentNode
        : null;
  }
  return undefined;
}

export function parseStartpageHtml(html: string): ParsedHtmlSearchResult[] {
  if (startpageChallengeDetected(html)) {
    throw new ProviderError(
      "STARTPAGE_CHALLENGE_DETECTED",
      "Startpage returned an automated-query challenge page.",
      "startpage_html_search",
    );
  }
  let root;
  try {
    root = parse(html);
  } catch {
    throw new ProviderError(
      "STARTPAGE_INVALID_HTML",
      "Startpage returned HTML that could not be parsed.",
      "startpage_html_search",
    );
  }
  for (const node of root.querySelectorAll("script, style")) node.remove();
  const anchors = root.querySelectorAll(
    "a.result-link, a[class*='result-title'], a[class*='result-link'], h3 a",
  );
  const results: ParsedHtmlSearchResult[] = [];
  const seen = new Set<string>();
  for (const anchor of anchors) {
    const title = cleanHtmlText(anchor.textContent);
    const url = validHttpUrl(anchor.getAttribute("href") ?? "");
    if (!title || !url || seen.has(url)) continue;
    const container = resultContainer(anchor);
    const snippetNode = container?.querySelector(
      "p[class*='description'], div[class*='description'], span[class*='description'], p[class*='snippet']",
    );
    const snippet = cleanHtmlText(snippetNode?.textContent);
    seen.add(url);
    results.push({ title, url, ...(snippet === undefined ? {} : { snippet }) });
  }
  if (results.length > 0) return results;
  const text = cleanHtmlText(root.textContent)?.toLowerCase() ?? "";
  if (
    root.querySelector("form") !== null &&
    (text.includes("no results") || text.includes("startpage"))
  ) {
    return [];
  }
  throw new ProviderError(
    "STARTPAGE_SCHEMA_DRIFT",
    "Startpage returned HTML without a recognized organic-result structure.",
    "startpage_html_search",
  );
}
