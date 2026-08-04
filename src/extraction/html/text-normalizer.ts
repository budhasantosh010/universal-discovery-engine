function removeControlCharacters(value: string): string {
  let output = "";
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const allowedWhitespace = codePoint === 9 || codePoint === 10 || codePoint === 13;
    if (allowedWhitespace || (codePoint >= 32 && codePoint !== 127)) output += character;
  }
  return output;
}

export function normalizeExtractedText(value: string): string {
  return removeControlCharacters(value.normalize("NFKC"))
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.replace(/[\t ]+/gu, " ").trim())
    .filter(
      (line, index, lines) => line.length > 0 || (index > 0 && lines[index - 1]?.length !== 0),
    )
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

export function truncateText(
  value: string,
  maximumCharacters: number,
): { content: string; truncated: boolean } {
  if (value.length <= maximumCharacters) return { content: value, truncated: false };
  const target = value.slice(0, maximumCharacters);
  const minimumBoundary = Math.floor(maximumCharacters * 0.75);
  const boundaries = [
    target.lastIndexOf("\n\n"),
    target.lastIndexOf(". "),
    target.lastIndexOf("! "),
    target.lastIndexOf("? "),
  ];
  const boundary = Math.max(...boundaries.filter((position) => position >= minimumBoundary));
  const content = (boundary >= minimumBoundary ? target.slice(0, boundary + 1) : target).trim();
  return { content, truncated: true };
}
