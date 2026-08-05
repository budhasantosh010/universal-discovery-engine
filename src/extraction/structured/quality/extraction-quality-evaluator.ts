import type {
  ExtractionCompletenessV1,
  ExtractionQualityV1,
  StructuredSectionV1,
} from "../contracts/index.js";
import { clampScore, normalizeStructuredText } from "../normalization/text-utils.js";

export interface ExtractionQualityInput {
  markdown: string;
  sections: readonly StructuredSectionV1[];
  tableCount: number;
  footnoteCount: number;
  linkCount: number;
  assetCount: number;
  truncated: boolean;
  requiresJavaScript?: boolean;
  requiresOcr?: boolean;
  encrypted?: boolean;
  malformed?: boolean;
  parserWarnings?: readonly string[];
}

function repeatedLineRatio(markdown: string): number {
  const lines = normalizeStructuredText(markdown)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length >= 12);
  if (lines.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  const repeated = [...counts.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  return repeated / lines.length;
}

function controlRatio(markdown: string): number {
  if (markdown.length === 0) return 0;
  const unsafeCharacters = Array.from(markdown).filter((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code !== 9 && code !== 10 && code !== 13 && (code < 32 || code === 127);
  }).length;
  return unsafeCharacters / markdown.length;
}

function completenessFor(score: number, usefulCharacters: number): ExtractionCompletenessV1 {
  if (usefulCharacters === 0) return "none";
  if (score >= 0.78 && usefulCharacters >= 800) return "high";
  if (score >= 0.5 && usefulCharacters >= 250) return "medium";
  return "low";
}

export function evaluateExtractionQuality(input: ExtractionQualityInput): ExtractionQualityV1 {
  const markdown = normalizeStructuredText(input.markdown);
  const markdownPunctuation = new Set(["#", ">", "*", "_", "`", "|", "[", "]", "(", ")", "-"]);
  const usefulCharacterCount = Array.from(markdown)
    .filter((character) => !markdownPunctuation.has(character))
    .join("")
    .trim().length;
  const headingCount = input.sections.filter((section) => section.sectionType === "heading").length;
  const paragraphCount = input.sections.filter(
    (section) => section.sectionType === "paragraph" || section.sectionType === "unknown",
  ).length;
  const listCount = input.sections.filter((section) =>
    ["ordered_list", "unordered_list", "task_list"].includes(section.sectionType),
  ).length;
  const blockquoteCount = input.sections.filter(
    (section) => section.sectionType === "blockquote",
  ).length;
  const codeBlockCount = input.sections.filter(
    (section) => section.sectionType === "code_block",
  ).length;
  const structureSignals = [
    headingCount > 0,
    paragraphCount > 0,
    listCount > 0,
    input.tableCount > 0,
    blockquoteCount > 0,
    codeBlockCount > 0,
    input.footnoteCount > 0,
  ].filter(Boolean).length;
  const structurePreservationScore = clampScore(
    usefulCharacterCount === 0 ? 0 : 0.35 + Math.min(0.65, structureSignals * 0.11),
  );
  const shortPenalty = usefulCharacterCount >= 1_000 ? 0 : (1_000 - usefulCharacterCount) / 1_500;
  const textQualityScore = clampScore(
    1 -
      Math.min(0.75, shortPenalty) -
      repeatedLineRatio(markdown) * 0.45 -
      controlRatio(markdown) * 5,
  );
  const boilerplateScore = clampScore(1 - repeatedLineRatio(markdown) * 0.8);
  const severeLimitation =
    Boolean(input.requiresJavaScript) ||
    Boolean(input.requiresOcr) ||
    Boolean(input.encrypted) ||
    Boolean(input.malformed);
  const completenessScore = clampScore(
    (structurePreservationScore + textQualityScore + boilerplateScore) / 3 -
      (input.truncated ? 0.15 : 0) -
      (severeLimitation ? 0.45 : 0),
  );
  const limitations = [
    ...(input.parserWarnings ?? []),
    ...(input.truncated ? ["Structured Markdown was truncated at a stable block boundary."] : []),
    ...(input.requiresJavaScript
      ? ["The resource may require JavaScript rendering for complete content."]
      : []),
    ...(input.requiresOcr ? ["The document requires OCR for usable text extraction."] : []),
    ...(input.encrypted ? ["The document is encrypted and requires manual review."] : []),
    ...(input.malformed ? ["The document was malformed and could not be parsed completely."] : []),
  ];
  return {
    usefulCharacterCount,
    headingCount,
    paragraphCount,
    listCount,
    tableCount: input.tableCount,
    blockquoteCount,
    codeBlockCount,
    footnoteCount: input.footnoteCount,
    linkCount: input.linkCount,
    assetCount: input.assetCount,
    structurePreservationScore,
    textQualityScore,
    boilerplateScore,
    completenessScore,
    completeness: completenessFor(completenessScore, usefulCharacterCount),
    requiresJavaScript: Boolean(input.requiresJavaScript),
    requiresOcr: Boolean(input.requiresOcr),
    encrypted: Boolean(input.encrypted),
    malformed: Boolean(input.malformed),
    truncated: input.truncated,
    limitations: [...new Set(limitations)],
  };
}
