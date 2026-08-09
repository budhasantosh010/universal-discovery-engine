import { createHash } from "node:crypto";

export interface ParsedVttCue {
  startSeconds: number;
  endSeconds: number;
  text: string;
  speaker?: string;
}

function seconds(value: string): number | undefined {
  const match = /^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})$/u.exec(value.trim());
  if (match === null) return undefined;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const secs = Number(match[3]);
  const millis = Number(match[4]);
  if (minutes > 59 || secs > 59) return undefined;
  return hours * 3600 + minutes * 60 + secs + millis / 1000;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&#(\d+);/gu, (_match, decimal: string) => {
      const code = Number(decimal);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/giu, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

function cleanCueText(value: string): { text: string; speaker?: string } {
  const speakerMatch = /<v(?:\.[^ >]+)?\s+([^>]+)>/iu.exec(value);
  const speaker = speakerMatch?.[1]?.trim();
  const text = decodeEntities(
    value
      .replace(
        /<\/?(?:c(?:\.[^ >]+)?|i|b|u|ruby|rt|lang(?:\s+[^>]*)?|v(?:\.[^ >]+)?(?:\s+[^>]*)?)>/giu,
        "",
      )
      .replace(/<[^>]+>/gu, "")
      .replace(/\u200b|\ufeff/gu, ""),
  )
    .replace(/[ \t]+/gu, " ")
    .replace(/\s*\n\s*/gu, " ")
    .trim();
  return { text, ...(speaker === undefined || speaker.length === 0 ? {} : { speaker }) };
}

export function parseWebVtt(input: string): ParsedVttCue[] {
  const normalized = input.replace(/^\ufeff/u, "").replace(/\r\n?/gu, "\n");
  const blocks = normalized.split(/\n{2,}/u);
  const cues: ParsedVttCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((line) => line.trimEnd());
    if (
      lines.length === 0 ||
      /^WEBVTT(?:\s|$)/u.test(lines[0] ?? "") ||
      /^(?:NOTE|STYLE|REGION)(?:\s|$)/u.test(lines[0] ?? "")
    )
      continue;
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const [left, rightWithSettings] = (lines[timingIndex] ?? "").split(/\s+-->\s+/u);
    if (left === undefined || rightWithSettings === undefined) continue;
    const right = rightWithSettings.trim().split(/\s+/u)[0];
    const startSeconds = seconds(left);
    const endSeconds = right === undefined ? undefined : seconds(right);
    if (startSeconds === undefined || endSeconds === undefined || endSeconds < startSeconds)
      continue;
    const cleaned = cleanCueText(lines.slice(timingIndex + 1).join("\n"));
    if (cleaned.text.length === 0) continue;
    cues.push({
      startSeconds,
      endSeconds,
      text: cleaned.text,
      ...(cleaned.speaker === undefined ? {} : { speaker: cleaned.speaker }),
    });
  }
  return cues;
}

function tokenOverlap(left: string[], right: string[]): number {
  const maximum = Math.min(left.length, right.length);
  for (let size = maximum; size >= 1; size -= 1) {
    let match = true;
    for (let index = 0; index < size; index += 1) {
      if (left[left.length - size + index]?.toLowerCase() !== right[index]?.toLowerCase()) {
        match = false;
        break;
      }
    }
    if (match) return size;
  }
  return 0;
}

export function deduplicateAutomaticCaptionCues(cues: ParsedVttCue[]): ParsedVttCue[] {
  const result: ParsedVttCue[] = [];
  for (const cue of cues) {
    const previous = result.at(-1);
    if (previous === undefined) {
      result.push({ ...cue });
      continue;
    }
    const previousText = previous.text.trim();
    const currentText = cue.text.trim();
    if (currentText === previousText) {
      previous.endSeconds = Math.max(previous.endSeconds, cue.endSeconds);
      continue;
    }
    if (
      currentText.toLowerCase().startsWith(previousText.toLowerCase()) &&
      currentText.length > previousText.length
    ) {
      previous.text = currentText;
      previous.endSeconds = Math.max(previous.endSeconds, cue.endSeconds);
      continue;
    }
    if (previousText.toLowerCase().startsWith(currentText.toLowerCase())) continue;
    const left = previousText.split(/\s+/u);
    const right = currentText.split(/\s+/u);
    const overlap = tokenOverlap(left, right);
    if (overlap > 0) {
      const remaining = right.slice(overlap).join(" ").trim();
      if (remaining.length === 0) {
        previous.endSeconds = Math.max(previous.endSeconds, cue.endSeconds);
        continue;
      }
      result.push({ ...cue, text: remaining });
      continue;
    }
    result.push({ ...cue });
  }
  return result;
}

export function vttCueContentHash(text: string): string {
  return createHash("sha256").update(text.trim().normalize("NFKC")).digest("hex");
}
