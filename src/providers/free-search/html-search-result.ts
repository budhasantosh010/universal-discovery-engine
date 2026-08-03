export interface ParsedHtmlSearchResult {
  title: string;
  url: string;
  snippet?: string;
}

export function cleanHtmlText(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  let withoutControlCharacters = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13 || code >= 32) {
      withoutControlCharacters += character;
    }
  }
  const cleaned = withoutControlCharacters.replace(/\s+/g, " ").trim();
  return cleaned.length === 0 ? undefined : cleaned;
}

export function validHttpUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}
