import { sha256Hex } from "../../contracts/index.js";

function withoutUnsafeControlCharacters(input: string): string {
  return Array.from(input)
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
    })
    .join("");
}

export function normalizeStructuredText(input: string): string {
  return withoutUnsafeControlCharacters(input.replace(/\r\n?/gu, "\n"))
    .normalize("NFC")
    .replace(/[ \t]+$/gmu, "")
    .replace(/\n{4,}/gu, "\n\n\n")
    .trim();
}

export function structuredWordCount(input: string): number {
  return (input.match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

export function truncateMarkdownAtBoundary(
  input: string,
  maximumCharacters: number,
): { content: string; truncated: boolean } {
  const normalized = normalizeStructuredText(input);
  if (normalized.length <= maximumCharacters) return { content: normalized, truncated: false };
  const floor = Math.max(1, Math.floor(maximumCharacters * 0.7));
  const boundaries = ["\n\n", "\n", ". ", "; ", " "];
  let end = maximumCharacters;
  for (const boundary of boundaries) {
    const index = normalized.lastIndexOf(boundary, maximumCharacters);
    if (index >= floor) {
      end = index + (boundary === " " ? 0 : boundary.length);
      break;
    }
  }
  return { content: normalized.slice(0, end).trimEnd(), truncated: true };
}

export function contentIdentity(input: string): string {
  return sha256Hex(input);
}

export function clampScore(value: number): number {
  return Number(Math.max(0, Math.min(1, value)).toFixed(3));
}
