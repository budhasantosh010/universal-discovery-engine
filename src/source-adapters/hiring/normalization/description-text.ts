import { parse } from "node-html-parser";

function decodeCommonEntities(value: string): string {
  return value
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&#(\d+);/gu, (_match, decimal: string) => {
      const codePoint = Number(decimal);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : " ";
    })
    .replace(/&#x([0-9a-f]+);/giu, (_match, hexadecimal: string) => {
      const codePoint = Number.parseInt(hexadecimal, 16);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : " ";
    });
}

export function normalizePlainText(
  value: string | undefined,
  maximumCharacters: number,
): string | undefined {
  if (value === undefined) return undefined;
  const withoutControlCharacters = Array.from(
    decodeCommonEntities(value).normalize("NFKC"),
    (character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (codePoint >= 0 && codePoint <= 8) ||
        codePoint === 11 ||
        codePoint === 12 ||
        (codePoint >= 14 && codePoint <= 31) ||
        codePoint === 127
        ? " "
        : character;
    },
  ).join("");
  const normalized = withoutControlCharacters
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  if (normalized.length === 0) return undefined;
  if (normalized.length <= maximumCharacters) return normalized;
  const bounded = normalized.slice(0, maximumCharacters);
  const boundary = Math.max(bounded.lastIndexOf("\n"), bounded.lastIndexOf(". "));
  return (
    boundary >= Math.floor(maximumCharacters * 0.8) ? bounded.slice(0, boundary + 1) : bounded
  ).trim();
}

export function inertHtmlToText(
  value: string | undefined,
  maximumCharacters: number,
): string | undefined {
  if (value === undefined) return undefined;
  const root = parse(decodeCommonEntities(value), {
    lowerCaseTagName: true,
    comment: false,
  });
  root
    .querySelectorAll("script,style,noscript,iframe,form,button,input,textarea,select,object,embed")
    .forEach((node) => node.remove());
  root.querySelectorAll("br,p,div,li,tr,h1,h2,h3,h4,h5,h6,section,article").forEach((node) => {
    node.insertAdjacentHTML("afterend", "\n");
  });
  return normalizePlainText(root.textContent, maximumCharacters);
}
