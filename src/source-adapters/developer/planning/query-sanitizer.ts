import { GitHubDeveloperError } from "../github/github-errors.js";
import { GITHUB_QUERY_SANITIZER_VERSION } from "../github/github-policy.js";

const RESERVED = [
  "created",
  "updated",
  "repo",
  "user",
  "org",
  "is",
  "type",
  "state",
  "label",
  "sort",
  "stars",
  "forks",
  "language",
] as const;
const reservedPattern = RESERVED.join("|");
const QUOTED_QUALIFIER = new RegExp(`(?:^|\\s)["'](?:${reservedPattern}):[^"']*["']`, "giu");
const QUALIFIER = new RegExp(`(?:^|\\s)(?:${reservedPattern}):(?:"[^"]*"|'[^']*'|[^\\s]*)`, "giu");

export interface SanitizedGitHubQuery {
  value: string;
  removedQualifiers: string[];
  version: string;
}

export function sanitizeGitHubSemanticQuery(input: string): SanitizedGitHubQuery {
  const removedQualifiers: string[] = [];
  const normalized = Array.from(input.normalize("NFKC"))
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x1f || codePoint === 0x7f ? " " : character;
    })
    .join("");
  const value = normalized
    .replace(QUOTED_QUALIFIER, (match) => {
      const trimmed = match.trim().replace(/^["']|["']$/gu, "");
      const qualifier = trimmed.split(":", 1)[0]?.toLowerCase();
      if (qualifier) removedQualifiers.push(qualifier);
      return " ";
    })
    .replace(QUALIFIER, (match) => {
      const trimmed = match.trim();
      const qualifier = trimmed.split(":", 1)[0]?.toLowerCase();
      if (qualifier) removedQualifiers.push(qualifier);
      return " ";
    })
    .replace(/\s+/gu, " ")
    .trim();
  if (value.length === 0) {
    throw new GitHubDeveloperError(
      "GITHUB_QUERY_EMPTY_AFTER_SANITIZATION",
      "GitHub query contained only reserved qualifiers after sanitation.",
    );
  }
  if (value.length > 1_000) {
    throw new GitHubDeveloperError(
      "GITHUB_QUERY_INVALID",
      "GitHub semantic query exceeds 1,000 characters.",
    );
  }
  return {
    value,
    removedQualifiers: [...new Set(removedQualifiers)],
    version: GITHUB_QUERY_SANITIZER_VERSION,
  };
}
