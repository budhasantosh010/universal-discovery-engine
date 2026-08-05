import { isIP } from "node:net";
import {
  deterministicStructuredSectionId,
  deterministicStructuredTableId,
  sha256Hex,
} from "../../contracts/index.js";
import { assertPublicIpAddress } from "../../security/ip-range-policy.js";
import { canonicalizePublicUrl, hostnameIsBlocked } from "../../security/url-canonicalizer.js";
import type {
  StructuredFootnoteV1,
  StructuredLinkV1,
  StructuredSectionTypeV1,
  StructuredSectionV1,
  StructuredTableV1,
} from "../contracts/index.js";
import {
  normalizeStructuredText,
  structuredWordCount,
  truncateMarkdownAtBoundary,
} from "./text-utils.js";

export interface MarkdownStructureLimits {
  maximumMarkdownCharacters: number;
  maximumSections: number;
  maximumTables: number;
  maximumLinks: number;
  maximumFootnotes: number;
  maximumTableRows: number;
  maximumTableColumns: number;
  maximumTableCellCharacters: number;
  maximumTableCells: number;
}

export interface ParsedMarkdownStructure {
  markdown: string;
  truncated: boolean;
  sections: StructuredSectionV1[];
  tables: StructuredTableV1[];
  links: StructuredLinkV1[];
  footnotes: StructuredFootnoteV1[];
  limitations: string[];
}

interface SectionDraft {
  sectionType: StructuredSectionTypeV1;
  markdown: string;
  text: string;
  heading?: string;
  headingLevel?: number;
  limitations: string[];
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/u;
const ORDERED = /^\s*\d+[.)]\s+/u;
const UNORDERED = /^\s*[-+*]\s+/u;
const TASK = /^\s*[-+*]\s+\[[ xX]\]\s+/u;
const FOOTNOTE = /^\[\^([^\]]+)\]:\s*(.*)$/u;
const TABLE_SEPARATOR = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/u;
const CODE_FENCE = /^\s*(`{3,}|~{3,})([^`]*)$/u;

function specialLine(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  const next = lines[index + 1] ?? "";
  return (
    HEADING.test(line) ||
    CODE_FENCE.test(line) ||
    TASK.test(line) ||
    ORDERED.test(line) ||
    UNORDERED.test(line) ||
    /^\s*>/u.test(line) ||
    FOOTNOTE.test(line) ||
    (/\|/u.test(line) && TABLE_SEPARATOR.test(next))
  );
}

function plainText(markdown: string): string {
  return normalizeStructuredText(
    markdown
      .replace(/^#{1,6}\s+/gmu, "")
      .replace(/^\s*>\s?/gmu, "")
      .replace(/^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gmu, "")
      .replace(/```[\s\S]*?```/gu, (block) => block.replace(/^```[^\n]*\n?|```$/gu, ""))
      .replace(/!\[([^\]]*)\]\([^)]*\)/gu, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
      .replace(/\[\^([^\]]+)\]/gu, "$1")
      .replace(/[*_~`]/gu, "")
      .replace(/\|/gu, " ")
      .replace(/-{3,}/gu, " "),
  );
}

function parseDrafts(markdown: string): {
  drafts: SectionDraft[];
  noteDefinitions: Map<string, string>;
} {
  const lines = markdown.split("\n");
  const drafts: SectionDraft[] = [];
  const noteDefinitions = new Map<string, string>();
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim().length === 0) {
      index += 1;
      continue;
    }
    const note = FOOTNOTE.exec(line);
    if (note !== null) {
      const label = note[1] ?? String(noteDefinitions.size + 1);
      const body = [note[2] ?? ""];
      index += 1;
      while (index < lines.length && /^\s{2,}\S/u.test(lines[index] ?? "")) {
        body.push((lines[index] ?? "").trim());
        index += 1;
      }
      noteDefinitions.set(label, normalizeStructuredText(body.join("\n")));
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      const headingMarks = heading[1] ?? "#";
      const title = normalizeStructuredText(heading[2] ?? "");
      drafts.push({
        sectionType: "heading",
        markdown: `${headingMarks} ${title}`,
        text: title,
        heading: title,
        headingLevel: headingMarks.length,
        limitations: [],
      });
      index += 1;
      continue;
    }
    const fence = CODE_FENCE.exec(line);
    if (fence !== null) {
      const marker = fence[1] ?? "```";
      const block = [line];
      index += 1;
      while (index < lines.length) {
        const current = lines[index] ?? "";
        block.push(current);
        index += 1;
        if (current.trimStart().startsWith(marker)) break;
      }
      const rendered = block.join("\n");
      drafts.push({
        sectionType: "code_block",
        markdown: rendered,
        text: plainText(rendered),
        limitations: ["Code is preserved as inert source text and is never executed."],
      });
      continue;
    }
    if (/\|/u.test(line) && TABLE_SEPARATOR.test(lines[index + 1] ?? "")) {
      const block = [line, lines[index + 1] ?? ""];
      index += 2;
      while (
        index < lines.length &&
        /\|/u.test(lines[index] ?? "") &&
        (lines[index] ?? "").trim()
      ) {
        block.push(lines[index] ?? "");
        index += 1;
      }
      const rendered = block.join("\n");
      drafts.push({
        sectionType: "table",
        markdown: rendered,
        text: plainText(rendered),
        limitations: [],
      });
      continue;
    }
    if (TASK.test(line) || ORDERED.test(line) || UNORDERED.test(line)) {
      const type: StructuredSectionTypeV1 = TASK.test(line)
        ? "task_list"
        : ORDERED.test(line)
          ? "ordered_list"
          : "unordered_list";
      const block = [line];
      index += 1;
      while (index < lines.length) {
        const current = lines[index] ?? "";
        if (current.trim().length === 0) break;
        if (HEADING.test(current) || CODE_FENCE.test(current) || FOOTNOTE.test(current)) break;
        if (
          TASK.test(current) ||
          ORDERED.test(current) ||
          UNORDERED.test(current) ||
          /^\s{2,}\S/u.test(current)
        ) {
          block.push(current);
          index += 1;
          continue;
        }
        break;
      }
      const rendered = block.join("\n");
      drafts.push({
        sectionType: type,
        markdown: rendered,
        text: plainText(rendered),
        limitations: [],
      });
      continue;
    }
    if (/^\s*>/u.test(line)) {
      const block = [line];
      index += 1;
      while (index < lines.length && /^\s*>/u.test(lines[index] ?? "")) {
        block.push(lines[index] ?? "");
        index += 1;
      }
      const rendered = block.join("\n");
      drafts.push({
        sectionType: "blockquote",
        markdown: rendered,
        text: plainText(rendered),
        limitations: [],
      });
      continue;
    }
    const paragraph = [line];
    index += 1;
    while (
      index < lines.length &&
      (lines[index] ?? "").trim().length > 0 &&
      !specialLine(lines, index)
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    const rendered = paragraph.join("\n");
    drafts.push({
      sectionType: /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u.test(rendered) ? "unknown" : "paragraph",
      markdown: rendered,
      text: plainText(rendered),
      limitations: [],
    });
  }
  return { drafts, noteDefinitions };
}

function splitTableRow(
  line: string,
  maximumColumns: number,
  maximumCellCharacters: number,
): string[] {
  const trimmed = line.trim().replace(/^\|/u, "").replace(/\|$/u, "");
  return trimmed
    .split(/(?<!\\)\|/u)
    .slice(0, maximumColumns)
    .map((cell) =>
      normalizeStructuredText(cell.replace(/\\\|/gu, "|")).slice(0, maximumCellCharacters),
    );
}

function tableMarkdown(headerRows: string[][], bodyRows: string[][], columns: number): string {
  if (columns === 0) return "";
  const row = (values: string[]) =>
    `| ${Array.from({ length: columns }, (_, index) => (values[index] ?? "").replace(/\|/gu, "\\|")).join(" | ")} |`;
  const header = headerRows[0] ?? Array.from({ length: columns }, () => "");
  return [
    row(header),
    row(Array.from({ length: columns }, () => "---")),
    ...headerRows.slice(1).map(row),
    ...bodyRows.map(row),
  ].join("\n");
}

function safeExternalUrl(value: string): { safe: boolean; normalized?: string; reason?: string } {
  try {
    const canonical = canonicalizePublicUrl(value);
    const hostname = new URL(canonical).hostname.replace(/^\[|\]$/gu, "");
    if (hostnameIsBlocked(hostname)) return { safe: false, reason: "blocked hostname" };
    if (isIP(hostname) !== 0) assertPublicIpAddress(hostname);
    return { safe: true, normalized: canonical };
  } catch {
    return { safe: false, reason: "unsafe or unsupported URL" };
  }
}

function sanitizeMarkdownLinks(markdown: string): string {
  const withoutImages = markdown.replace(/!\[([^\]]*)\]\(([^)]*)\)/gu, (_match, alt: string) =>
    normalizeStructuredText(alt),
  );
  return withoutImages.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/gu,
    (_match, text: string, target: string) => {
      const cleanText = normalizeStructuredText(text);
      const cleanTarget = target.trim();
      if (cleanTarget.startsWith("#") || /^\.?\.?\//u.test(cleanTarget)) {
        return `[${cleanText}](${cleanTarget})`;
      }
      const external = safeExternalUrl(cleanTarget);
      return external.safe && external.normalized !== undefined
        ? `[${cleanText}](${external.normalized})`
        : cleanText;
    },
  );
}

function linksForSection(
  itemId: string,
  sectionId: string,
  markdown: string,
  startSequence: number,
  maximumLinks: number,
): StructuredLinkV1[] {
  const links: StructuredLinkV1[] = [];
  const matcher = /(?<!!)\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/gu;
  for (const match of markdown.matchAll(matcher)) {
    if (startSequence + links.length >= maximumLinks) break;
    const text = normalizeStructuredText(match[1] ?? "");
    const target = (match[2] ?? "").trim();
    const internal = target.startsWith("#") || /^\.?\.?\//u.test(target);
    const external = internal ? undefined : safeExternalUrl(target);
    const safe = internal || external?.safe === true;
    const url = internal ? target : (external?.normalized ?? target);
    const sequence = startSequence + links.length;
    links.push({
      linkId: `link_${sha256Hex(`${itemId}\n${String(sequence)}\n${text}\n${url}`)}`,
      ...(text.length === 0 ? {} : { text }),
      url,
      internal,
      sourceSectionId: sectionId,
      safe,
      ...(!safe ? { rejectedReason: external?.reason ?? "unsafe URL" } : {}),
    });
  }
  return links;
}

function tableForSection(input: {
  itemId: string;
  sectionId: string;
  sequence: number;
  markdown: string;
  limits: MarkdownStructureLimits;
  remainingCells: number;
}): StructuredTableV1 | undefined {
  const lines = input.markdown.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length < 2 || !TABLE_SEPARATOR.test(lines[1] ?? "")) return undefined;
  const maximumRows = Math.min(input.limits.maximumTableRows, Math.max(0, input.remainingCells));
  const sourceRows = [lines[0] ?? "", ...lines.slice(2)].slice(0, maximumRows);
  let remaining = input.remainingCells;
  const rows: string[][] = [];
  let truncated = sourceRows.length < lines.length - 1;
  for (const line of sourceRows) {
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const columns = Math.min(input.limits.maximumTableColumns, remaining);
    const parsed = splitTableRow(line, columns, input.limits.maximumTableCellCharacters);
    remaining -= parsed.length;
    rows.push(parsed);
  }
  const headerRows = rows.length === 0 ? [] : [rows[0] ?? []];
  const bodyRows = rows.slice(1);
  const columnCount = rows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
  const markdown = tableMarkdown(headerRows, bodyRows, columnCount);
  const hash = sha256Hex(markdown);
  return {
    tableId: deterministicStructuredTableId({
      structuredContentItemId: input.itemId,
      sequence: input.sequence,
      contentHash: hash,
    }),
    sourceSectionId: input.sectionId,
    sequence: input.sequence,
    headerRows,
    bodyRows,
    columnCount,
    rowCount: rows.length,
    hasMergedCells: false,
    truncated,
    markdown,
    contentHash: hash,
    limitations: truncated
      ? ["The table exceeded a configured row, column, cell, or total-cell limit."]
      : [],
  };
}

export function parseMarkdownStructure(input: {
  structuredContentItemId: string;
  markdown: string;
  limits: MarkdownStructureLimits;
}): ParsedMarkdownStructure {
  const limited = truncateMarkdownAtBoundary(
    sanitizeMarkdownLinks(input.markdown),
    input.limits.maximumMarkdownCharacters,
  );
  const parsed = parseDrafts(limited.content);
  const noSourceHeadings = !parsed.drafts.some((draft) => draft.sectionType === "heading");
  const limitedDrafts = parsed.drafts.slice(0, input.limits.maximumSections);
  const sectionLimitReached = limitedDrafts.length < parsed.drafts.length;
  const sections: StructuredSectionV1[] = [];
  const headingStack: Array<{ level: number; sectionId: string }> = [];
  const tables: StructuredTableV1[] = [];
  const links: StructuredLinkV1[] = [];
  let usedCells = 0;

  for (const [sequence, draft] of limitedDrafts.entries()) {
    if (draft.sectionType === "heading") {
      while (
        headingStack.length > 0 &&
        (headingStack.at(-1)?.level ?? 0) >= (draft.headingLevel ?? 1)
      ) {
        headingStack.pop();
      }
    }
    const parentSectionId = headingStack.at(-1)?.sectionId;
    const contentHash = sha256Hex(draft.markdown);
    const sectionId = deterministicStructuredSectionId({
      structuredContentItemId: input.structuredContentItemId,
      sequence,
      sectionType: draft.sectionType,
      contentHash,
    });
    const sectionLinks = linksForSection(
      input.structuredContentItemId,
      sectionId,
      draft.markdown,
      links.length,
      input.limits.maximumLinks,
    );
    links.push(...sectionLinks);
    let table: StructuredTableV1 | undefined;
    if (draft.sectionType === "table" && tables.length < input.limits.maximumTables) {
      table = tableForSection({
        itemId: input.structuredContentItemId,
        sectionId,
        sequence: tables.length,
        markdown: draft.markdown,
        limits: input.limits,
        remainingCells: Math.max(0, input.limits.maximumTableCells - usedCells),
      });
      if (table !== undefined) {
        tables.push(table);
        usedCells += table.rowCount * table.columnCount;
      }
    }
    const footnoteIds = [...draft.markdown.matchAll(/\[\^([^\]]+)\]/gu)]
      .map((match) => match[1])
      .filter((value): value is string => value !== undefined && parsed.noteDefinitions.has(value))
      .map((label) => `footnote_${sha256Hex(`${input.structuredContentItemId}\n${label}`)}`);
    const limitations = [
      ...draft.limitations,
      ...(noSourceHeadings && draft.sectionType !== "heading"
        ? ["Synthetic section boundary; the source did not expose headings."]
        : []),
      ...(sectionLimitReached && sequence === limitedDrafts.length - 1
        ? ["Later sections were omitted after the configured section limit."]
        : []),
      ...(draft.sectionType === "table" && table === undefined
        ? ["The table was omitted after the configured table or cell limit."]
        : []),
    ];
    const section: StructuredSectionV1 = {
      sectionId,
      ...(parentSectionId === undefined ? {} : { parentSectionId }),
      sectionType: draft.sectionType,
      ...(draft.heading === undefined ? {} : { heading: draft.heading }),
      ...(draft.headingLevel === undefined ? {} : { headingLevel: draft.headingLevel }),
      sequence,
      text: draft.text,
      markdown: draft.markdown,
      characterCount: draft.text.length,
      wordCount: structuredWordCount(draft.text),
      contentHash,
      tableIds: table === undefined ? [] : [table.tableId],
      linkIds: sectionLinks.map((link) => link.linkId),
      footnoteIds,
      limitations: [...new Set(limitations)],
    };
    sections.push(section);
    if (draft.sectionType === "heading") {
      headingStack.push({ level: draft.headingLevel ?? 1, sectionId });
    }
  }

  const sectionByFootnoteId = new Map<string, string>();
  for (const section of sections) {
    for (const id of section.footnoteIds) {
      if (!sectionByFootnoteId.has(id)) sectionByFootnoteId.set(id, section.sectionId);
    }
  }
  const footnotes: StructuredFootnoteV1[] = [];
  for (const [label, text] of [...parsed.noteDefinitions.entries()].slice(
    0,
    input.limits.maximumFootnotes,
  )) {
    if (text.length === 0) continue;
    const footnoteId = `footnote_${sha256Hex(`${input.structuredContentItemId}\n${label}`)}`;
    footnotes.push({
      footnoteId,
      label,
      text,
      markdown: `[^${label}]: ${text}`,
      ...(sectionByFootnoteId.get(footnoteId) === undefined
        ? {}
        : { sourceSectionId: sectionByFootnoteId.get(footnoteId) }),
    });
  }

  return {
    markdown: limited.content,
    truncated: limited.truncated || sectionLimitReached,
    sections,
    tables,
    links,
    footnotes,
    limitations: [
      ...(limited.truncated
        ? ["Markdown exceeded the configured character limit and was truncated."]
        : []),
      ...(sectionLimitReached ? ["The resource exceeded the configured section limit."] : []),
      ...(links.length >= input.limits.maximumLinks
        ? ["The resource reached the configured link limit."]
        : []),
      ...(parsed.noteDefinitions.size > input.limits.maximumFootnotes
        ? ["The resource exceeded the configured footnote limit."]
        : []),
    ],
  };
}
