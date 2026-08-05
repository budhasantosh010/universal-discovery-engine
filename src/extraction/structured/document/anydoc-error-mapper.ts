import type { ConvertErrorCode } from "@firecrawl/anydoc";

export interface MappedAnyDocError {
  failureCode: string;
  safeFailureMessage: string;
  outcome: "failed" | "manual_required" | "ocr_required";
  encrypted: boolean;
  malformed: boolean;
  requiresOcr: boolean;
}

function convertCode(error: unknown): ConvertErrorCode | undefined {
  if (error === null || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? (code as ConvertErrorCode) : undefined;
}

export function mapAnyDocError(error: unknown, detectedFormat?: string): MappedAnyDocError {
  const code = convertCode(error);
  if (code === "encrypted") {
    return {
      failureCode: "DOCUMENT_ENCRYPTED",
      safeFailureMessage:
        "The document is encrypted or password-protected and requires manual review.",
      outcome: "manual_required",
      encrypted: true,
      malformed: false,
      requiresOcr: false,
    };
  }
  if (code === "unsupported" && detectedFormat === "pdf") {
    return {
      failureCode: "DOCUMENT_OCR_REQUIRED",
      safeFailureMessage: "The PDF appears to require OCR, which is not enabled in this milestone.",
      outcome: "ocr_required",
      encrypted: false,
      malformed: false,
      requiresOcr: true,
    };
  }
  if (code === "unsupported") {
    return {
      failureCode: "DOCUMENT_FORMAT_UNSUPPORTED",
      safeFailureMessage: "The document format is not supported by the local parser.",
      outcome: "manual_required",
      encrypted: false,
      malformed: false,
      requiresOcr: false,
    };
  }
  if (code === "malformed") {
    return {
      failureCode: "DOCUMENT_MALFORMED",
      safeFailureMessage: "The document is structurally malformed and could not be parsed safely.",
      outcome: "failed",
      encrypted: false,
      malformed: true,
      requiresOcr: false,
    };
  }
  if (code === "resourceLimit") {
    return {
      failureCode: "DOCUMENT_PARSER_RESOURCE_LIMIT",
      safeFailureMessage: "The document exceeded a parser safety limit.",
      outcome: "failed",
      encrypted: false,
      malformed: false,
      requiresOcr: false,
    };
  }
  if (code === "missingPart") {
    return {
      failureCode: "DOCUMENT_REQUIRED_PART_MISSING",
      safeFailureMessage: "A required document package part was missing.",
      outcome: "failed",
      encrypted: false,
      malformed: true,
      requiresOcr: false,
    };
  }
  return {
    failureCode: code === "io" ? "DOCUMENT_PARSER_IO_ERROR" : "DOCUMENT_WORKER_EXIT_FAILED",
    safeFailureMessage:
      code === "io"
        ? "The parser could not read the temporary document input."
        : "The local document parser failed safely.",
    outcome: "failed",
    encrypted: false,
    malformed: false,
    requiresOcr: false,
  };
}
