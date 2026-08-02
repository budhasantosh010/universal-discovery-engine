const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x2F;": "/",
};

function removeControlCharacters(value: string): string {
  let cleaned = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    const control =
      code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127;
    cleaned += control ? " " : character;
  }
  return cleaned;
}

export function stripHackerNewsHtml(value: string | null | undefined, maximum = 600): string {
  if (!value) return "";
  let text = value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  for (const [entity, replacement] of Object.entries(ENTITIES)) {
    text = text.split(entity).join(replacement);
  }
  text = removeControlCharacters(
    text.replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code))),
  )
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, maximum).trim();
}
