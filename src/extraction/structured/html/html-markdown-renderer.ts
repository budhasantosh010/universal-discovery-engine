import { HTMLElement, parse, type Node } from "node-html-parser";
import { normalizeStructuredText } from "../normalization/index.js";

export interface HtmlMarkdownRenderResult {
  markdown: string;
  mergedTableFlags: boolean[];
  limitations: string[];
}

function normalizeInlineWhitespace(value: string): string {
  return Array.from(value)
    .map((character) => (["\t", "\r", "\f", "\v"].includes(character) ? " " : character))
    .join("")
    .replace(/ +/gu, " ");
}

function escapedText(value: string): string {
  return normalizeInlineWhitespace(value)
    .replace(/\\/gu, "\\\\")
    .replace(/([*_~`[\]])/gu, "\\$1");
}

function inlineText(node: Node): string {
  if (!(node instanceof HTMLElement)) return escapedText(node.text);
  const tag = node.tagName.toLowerCase();
  const children = node.childNodes.map(inlineText).join("");
  if (tag === "br") return "  \n";
  if (tag === "strong" || tag === "b") return children.trim() ? `**${children.trim()}**` : "";
  if (tag === "em" || tag === "i") return children.trim() ? `*${children.trim()}*` : "";
  if (tag === "del" || tag === "s" || tag === "strike") {
    return children.trim() ? `~~${children.trim()}~~` : "";
  }
  if (tag === "code") {
    const value = normalizeStructuredText(node.textContent).replace(/`/gu, "\\`");
    return value.length === 0 ? "" : `\`${value}\``;
  }
  if (tag === "a") {
    const label = children.trim() || escapedText(node.getAttribute("aria-label") ?? "").trim();
    const href = node.getAttribute("href")?.trim();
    if (label.length === 0) return "";
    if (
      href?.startsWith("#fn") === true ||
      /footnote-ref/iu.test(node.getAttribute("class") ?? "")
    ) {
      const footnoteLabel =
        (href ?? "").replace(/^#fn(?:ref)?[-_:]?/iu, "") || label.replace(/[^\p{L}\p{N}_-]/gu, "");
      return footnoteLabel.length === 0 ? label : `[^${footnoteLabel}]`;
    }
    return href === undefined || href.length === 0 ? label : `[${label}](${href})`;
  }
  if (tag === "img") {
    return escapedText(node.getAttribute("alt") ?? node.getAttribute("title") ?? "");
  }
  if (tag === "sup" || tag === "sub") return children;
  return children;
}

function belongsToTable(node: HTMLElement, table: HTMLElement): boolean {
  let current: HTMLElement | null = node.parentNode;
  while (current !== null) {
    if (current.tagName.toLowerCase() === "table") return current === table;
    current = current.parentNode;
  }
  return false;
}

function cellText(cell: HTMLElement): string {
  const nestedTables = cell.querySelectorAll("table");
  for (const nested of nestedTables) nested.remove();
  return normalizeStructuredText(cell.childNodes.map(inlineText).join(" ")).replace(/\|/gu, "\\|");
}

function tableMarkdown(table: HTMLElement): {
  markdown: string;
  merged: boolean;
  limitation?: string;
} {
  const rows = table.querySelectorAll("tr").filter((row) => belongsToTable(row, table));
  const grid: string[][] = [];
  const occupied = new Set<string>();
  let merged = false;
  let headerRows = 0;
  for (const [rowIndex, row] of rows.entries()) {
    const cells = row.querySelectorAll("th,td").filter((cell) => cell.parentNode === row);
    const output: string[] = [];
    let column = 0;
    const inHead = row.closest("thead") !== null;
    if (inHead || cells.some((cell) => cell.tagName.toLowerCase() === "th"))
      headerRows = rowIndex + 1;
    for (const cell of cells) {
      while (occupied.has(`${String(rowIndex)}:${String(column)}`)) {
        output[column] = output[column] ?? "";
        column += 1;
      }
      const rowSpan = Math.max(1, Math.min(100, Number(cell.getAttribute("rowspan") ?? "1") || 1));
      const colSpan = Math.max(1, Math.min(100, Number(cell.getAttribute("colspan") ?? "1") || 1));
      if (rowSpan > 1 || colSpan > 1) merged = true;
      output[column] = cellText(cell);
      for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
        for (let columnOffset = 0; columnOffset < colSpan; columnOffset += 1) {
          if (rowOffset === 0 && columnOffset === 0) continue;
          occupied.add(`${String(rowIndex + rowOffset)}:${String(column + columnOffset)}`);
          if (rowOffset === 0) output[column + columnOffset] = "";
        }
      }
      column += colSpan;
    }
    for (let index = 0; index < output.length; index += 1) output[index] = output[index] ?? "";
    if (output.length > 0) grid.push(output);
  }
  if (grid.length === 0)
    return { markdown: "", merged, limitation: "The HTML table contained no readable cells." };
  const width = grid.reduce((maximum, row) => Math.max(maximum, row.length), 0);
  const render = (row: string[]) =>
    `| ${Array.from({ length: width }, (_, index) => row[index] ?? "").join(" | ")} |`;
  const effectiveHeaderRows = Math.max(1, headerRows);
  const firstHeader = grid[0] ?? [];
  const output = [
    render(firstHeader),
    render(Array.from({ length: width }, () => "---")),
    ...grid.slice(1, effectiveHeaderRows).map(render),
    ...grid.slice(effectiveHeaderRows).map(render),
  ];
  const caption = normalizeStructuredText(table.querySelector("caption")?.textContent ?? "");
  return {
    markdown: `${caption.length === 0 ? "" : `**${escapedText(caption)}**\n\n`}${output.join("\n")}`,
    merged,
    ...(merged
      ? { limitation: "Merged HTML cells were represented once; covered positions remain empty." }
      : {}),
  };
}

function listMarkdown(node: HTMLElement, ordered: boolean, depth: number): string {
  const items = node.childNodes.filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.tagName.toLowerCase() === "li",
  );
  return items
    .map((item, index) => {
      const nestedLists = item.childNodes.filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && ["ul", "ol"].includes(child.tagName.toLowerCase()),
      );
      const contentNodes = item.childNodes.filter(
        (child) => !nestedLists.includes(child as HTMLElement),
      );
      const content = normalizeStructuredText(contentNodes.map(inlineText).join(" "));
      const task = item.getAttribute("data-structured-task");
      const marker =
        task === "checked"
          ? "- [x]"
          : task === "unchecked"
            ? "- [ ]"
            : ordered
              ? `${String(index + 1)}.`
              : "-";
      const indent = "  ".repeat(depth);
      const nested = nestedLists
        .map((list) => listMarkdown(list, list.tagName.toLowerCase() === "ol", depth + 1))
        .filter(Boolean)
        .join("\n");
      return `${indent}${marker} ${content}${nested.length === 0 ? "" : `\n${nested}`}`;
    })
    .join("\n");
}

function blockMarkdown(node: Node, mergedTableFlags: boolean[], limitations: string[]): string {
  if (!(node instanceof HTMLElement)) return normalizeStructuredText(node.text);
  const tag = node.tagName.toLowerCase();
  const children = () =>
    node.childNodes
      .map((child) => blockMarkdown(child, mergedTableFlags, limitations))
      .filter(Boolean)
      .join("\n\n");
  if (/^h[1-6]$/u.test(tag)) {
    const level = Number(tag.slice(1));
    const text = normalizeStructuredText(node.childNodes.map(inlineText).join(""));
    return text.length === 0 ? "" : `${"#".repeat(level)} ${text}`;
  }
  if (tag === "p") {
    const text = normalizeStructuredText(node.childNodes.map(inlineText).join("")).replace(
      /\\\[\^([^\]]+)\\\]/gu,
      "[^$1]",
    );
    return text;
  }
  if (tag === "ul" || tag === "ol") return listMarkdown(node, tag === "ol", 0);
  if (tag === "blockquote") {
    const text = normalizeStructuredText(children());
    return text
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
  }
  if (tag === "pre") {
    const code = node.querySelector("code");
    const rawCode = node.innerHTML.match(
      /^\s*<code(?:\s+class=["'][^"']*["'])?>([\s\S]*?)<\/code>\s*$/iu,
    );
    const codeMarkup = rawCode?.[1];
    const text = (
      code?.innerText ??
      (codeMarkup === undefined ? node.innerText : parse(`<div>${codeMarkup}</div>`).innerText)
    )
      .replace(/\r\n?/gu, "\n")
      .split("\u0000")
      .join("")
      .trimEnd();
    const fence = text.includes("```") ? "````" : "```";
    const language =
      code?.getAttribute("class")?.match(/language-([\w+-]+)/u)?.[1] ??
      node.innerHTML.match(/<code\s+class=["'][^"']*language-([\w+-]+)[^"']*["']/iu)?.[1] ??
      "";
    return `${fence}${language}\n${text}\n${fence}`;
  }
  if (tag === "hr") return "---";
  if (tag === "table") {
    const rendered = tableMarkdown(node);
    mergedTableFlags.push(rendered.merged);
    if (rendered.limitation !== undefined) limitations.push(rendered.limitation);
    return rendered.markdown;
  }
  if (tag === "dl") {
    return node.childNodes
      .filter((child): child is HTMLElement => child instanceof HTMLElement)
      .map((child) => {
        const text = normalizeStructuredText(child.childNodes.map(inlineText).join(""));
        return child.tagName.toLowerCase() === "dt" ? `**${text}**` : text;
      })
      .filter(Boolean)
      .join("\n\n");
  }
  if (tag === "li" && /^fn[-_:]?/iu.test(node.getAttribute("id") ?? "")) {
    const label = (node.getAttribute("id") ?? "").replace(/^fn[-_:]?/iu, "") || "note";
    const text = normalizeStructuredText(node.childNodes.map(inlineText).join(""));
    return text.length === 0 ? "" : `[^${label}]: ${text}`;
  }
  if (
    [
      "article",
      "main",
      "section",
      "div",
      "header",
      "aside",
      "figure",
      "figcaption",
      "details",
      "summary",
    ].includes(tag)
  ) {
    return children();
  }
  return normalizeStructuredText(node.childNodes.map(inlineText).join(""));
}

export function renderSanitizedHtmlToGfm(root: HTMLElement): HtmlMarkdownRenderResult {
  const mergedTableFlags: boolean[] = [];
  const limitations: string[] = [];
  const markdown = normalizeStructuredText(
    root.childNodes
      .map((node) => blockMarkdown(node, mergedTableFlags, limitations))
      .filter(Boolean)
      .join("\n\n"),
  );
  return { markdown, mergedTableFlags, limitations: [...new Set(limitations)] };
}
