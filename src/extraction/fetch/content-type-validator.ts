import { ExtractionError } from "./extraction-error.js";

const ACCEPTED_PAGE_TYPES = ["text/html", "application/xhtml+xml", "application/ld+json"];

function binarySignature(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  const signatures = [
    [0x25, 0x50, 0x44, 0x46],
    [0x50, 0x4b, 0x03, 0x04],
    [0x89, 0x50, 0x4e, 0x47],
    [0xff, 0xd8, 0xff],
    [0x47, 0x49, 0x46, 0x38],
  ];
  return signatures.some((signature) => signature.every((byte, index) => bytes[index] === byte));
}

function mostlyBinary(bytes: Uint8Array): boolean {
  const sample = bytes.slice(0, Math.min(bytes.length, 1_024));
  if (sample.length === 0) return false;
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0 || byte < 9 || (byte > 13 && byte < 32)) suspicious += 1;
  }
  return suspicious / sample.length > 0.1;
}

export function validatePageContentType(contentType: string | undefined, bytes: Uint8Array): void {
  const normalized = contentType?.split(";")[0]?.trim().toLowerCase();
  if (normalized !== undefined && !ACCEPTED_PAGE_TYPES.includes(normalized)) {
    throw new ExtractionError(
      "EXTRACTION_CONTENT_TYPE_UNSUPPORTED",
      "The response is not a supported public HTML or JSON-LD document.",
    );
  }
  if (binarySignature(bytes) || mostlyBinary(bytes)) {
    throw new ExtractionError(
      normalized === undefined
        ? "EXTRACTION_BINARY_CONTENT_DETECTED"
        : "EXTRACTION_CONTENT_TYPE_MISMATCH",
      "The response appears to contain binary data rather than public HTML.",
    );
  }
  const preview = new TextDecoder().decode(bytes.slice(0, 1_024)).trim().toLowerCase();
  if (
    normalized !== "application/ld+json" &&
    preview.length > 0 &&
    !/[<{]/u.test(preview.slice(0, 32)) &&
    !preview.includes("<!doctype") &&
    !preview.includes("<html")
  ) {
    throw new ExtractionError(
      "EXTRACTION_CONTENT_TYPE_MISMATCH",
      "The response did not resemble an HTML document.",
    );
  }
}
