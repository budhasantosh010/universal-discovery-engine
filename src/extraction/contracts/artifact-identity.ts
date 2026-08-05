import { createHash } from "node:crypto";

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .filter((key) => source[key] !== undefined)
        .map((key) => [key, canonicalValue(source[key])]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function canonicalDigest(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export function deterministicArtifactId(
  requestId: string,
  artifactKind: string,
  canonicalContentWithoutId: unknown,
): string {
  return `artifact_${sha256Hex(`${requestId}\n${artifactKind}\n${canonicalJson(canonicalContentWithoutId)}`)}`;
}

export function deterministicFrontierItemId(
  requestId: string,
  sourceResultId: string,
  canonicalUrl: string,
): string {
  return `frontier_${sha256Hex(`${requestId}\n${sourceResultId}\n${canonicalUrl}`)}`;
}

export function deterministicExtractionItemId(
  requestId: string,
  frontierItemId: string,
  canonicalUrl: string,
): string {
  return `extraction_${sha256Hex(`${requestId}\n${frontierItemId}\n${canonicalUrl}`)}`;
}

export function deterministicStructuredContentItemId(input: {
  requestId: string;
  sourceResultId: string;
  frontierItemId: string;
  canonicalUrl: string;
  parserProviderId: string;
  parserVersion: string;
}): string {
  return `structured_${sha256Hex(
    [
      input.requestId,
      input.sourceResultId,
      input.frontierItemId,
      input.canonicalUrl,
      input.parserProviderId,
      input.parserVersion,
    ].join("\n"),
  )}`;
}

export function deterministicStructuredSectionId(input: {
  structuredContentItemId: string;
  sequence: number;
  sectionType: string;
  contentHash: string;
}): string {
  return `section_${sha256Hex(
    [
      input.structuredContentItemId,
      String(input.sequence),
      input.sectionType,
      input.contentHash,
    ].join("\n"),
  )}`;
}

export function deterministicStructuredTableId(input: {
  structuredContentItemId: string;
  sequence: number;
  contentHash: string;
}): string {
  return `table_${sha256Hex(
    [input.structuredContentItemId, String(input.sequence), input.contentHash].join("\n"),
  )}`;
}
