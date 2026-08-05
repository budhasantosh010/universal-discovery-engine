import type { HTMLElement } from "node-html-parser";
import { sha256Hex } from "../contracts/index.js";
import { normalizeExtractedText, truncateText } from "./text-normalizer.js";

export interface MainTextExtraction {
  content: string;
  characterCount: number;
  wordCount: number;
  truncated: boolean;
  contentHash: string;
  extractionMethod: string;
  confidence: number;
  limitations: string[];
}

function usefulText(node: HTMLElement | null): string {
  return normalizeExtractedText(node?.structuredText ?? "");
}

function densityScore(node: HTMLElement): number {
  const text = usefulText(node);
  if (text.length === 0) return 0;
  const linkText = node
    .querySelectorAll("a")
    .reduce((sum, anchor) => sum + normalizeExtractedText(anchor.textContent).length, 0);
  const linkRatio = Math.min(1, linkText / Math.max(1, text.length));
  const sentences = (text.match(/[.!?](?:\s|$)/gu) ?? []).length;
  const headings = node.querySelectorAll("h1,h2,h3,h4,h5,h6").length;
  const paragraphs = node.querySelectorAll("p").length;
  return text.length * (1 - linkRatio) + sentences * 50 + headings * 100 + paragraphs * 25;
}

export function selectMainContent(root: HTMLElement): {
  node: HTMLElement;
  method: string;
  confidence: number;
} {
  const article = root.querySelector("article");
  if (article !== null && usefulText(article).length >= 200) {
    return { node: article, method: "article_element", confidence: 0.92 };
  }
  const main = root.querySelector("main");
  if (main !== null && usefulText(main).length >= 200) {
    return { node: main, method: "main_element", confidence: 0.88 };
  }
  const semantic = root.querySelector(
    "[role='main'], .article-content, .post-content, .entry-content, .main-content, #content",
  );
  if (semantic !== null && usefulText(semantic).length >= 200) {
    return { node: semantic, method: "semantic_content_container", confidence: 0.8 };
  }
  const candidates = root
    .querySelectorAll("section,div")
    .map((node) => ({ node, score: densityScore(node) }))
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score);
  const dense = candidates[0]?.node;
  if (dense !== undefined && usefulText(dense).length >= 200) {
    return { node: dense, method: "text_density_candidate", confidence: 0.68 };
  }
  return { node: root, method: "cleaned_body_fallback", confidence: 0.5 };
}

export function extractMainText(
  root: HTMLElement,
  maximumCharacters: number,
  minimumUsefulCharacters: number,
): MainTextExtraction | undefined {
  const candidate = selectMainContent(root);
  const normalized = usefulText(candidate.node);
  if (normalized.length < minimumUsefulCharacters) return undefined;
  const truncated = truncateText(normalized, maximumCharacters);
  const words = truncated.content.match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu) ?? [];
  return {
    content: truncated.content,
    characterCount: truncated.content.length,
    wordCount: words.length,
    truncated: truncated.truncated,
    contentHash: sha256Hex(truncated.content),
    extractionMethod: candidate.method,
    confidence: candidate.confidence,
    limitations: truncated.truncated
      ? ["Extracted text exceeded the configured limit and was truncated at a stable boundary."]
      : [],
  };
}
