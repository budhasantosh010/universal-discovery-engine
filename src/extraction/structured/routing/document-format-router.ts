import { Format, formatFromBytes, formatFromExtension } from "@firecrawl/anydoc";
import type { StructuredParserProviderIdV1, StructuredResourceKindV1 } from "../contracts/index.js";

export type ContentParserRoute =
  "html_structurer" | "anydoc_document_parser" | "ocr_required" | "unsupported" | "manual_required";

export interface ContentRouteDecision {
  route: ContentParserRoute;
  resourceKind: StructuredResourceKindV1;
  parserProviderId: StructuredParserProviderIdV1;
  declaredContentType?: string;
  detectedFormat?: string;
  detectedExtension?: string;
  originalFileNameHint?: string;
  failureCode?: string;
  safeFailureMessage?: string;
  limitations: string[];
}

export interface ContentRouteInput {
  bytes: Uint8Array;
  contentType?: string;
  contentDisposition?: string;
  finalUrl: string;
}

const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);
const CSV_TYPES = new Set(["text/csv", "application/csv", "text/comma-separated-values"]);
const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.ms-word",
  "application/vnd.ms-powerpoint",
  "application/mspowerpoint",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-word.document.macroenabled.12",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-powerpoint.presentation.macroenabled.12",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel.sheet.macroenabled.12",
  "application/vnd.ms-excel.sheet.binary.macroenabled.12",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/rtf",
  "text/rtf",
  "application/epub+zip",
  "application/octet-stream",
  ...CSV_TYPES,
]);

const UNSUPPORTED_TYPES = /^(?:image|audio|video)\//u;
const UNSAFE_ARCHIVE_TYPES = new Set([
  "application/x-rar-compressed",
  "application/x-7z-compressed",
  "application/x-tar",
  "application/gzip",
  "application/x-bzip2",
]);

function normalizedType(value: string | undefined): string | undefined {
  const normalized = value?.split(";")[0]?.trim().toLowerCase();
  return normalized === undefined || normalized.length === 0 ? undefined : normalized;
}

function safeFileNameHint(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127;
    })
    .join("")
    .slice(0, 1_024);
}

function fileNameFromDisposition(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const utf = /filename\*\s*=\s*UTF-8''([^;]+)/iu.exec(value)?.[1];
  const basic = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/iu.exec(value);
  const candidate = utf ?? basic?.[1] ?? basic?.[2];
  if (candidate === undefined) return undefined;
  try {
    return safeFileNameHint(decodeURIComponent(candidate.trim()));
  } catch {
    return safeFileNameHint(candidate.trim());
  }
}

function extensionFromName(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const clean = value.split(/[?#]/u)[0] ?? value;
  const name = clean.split(/[\\/]/u).at(-1) ?? clean;
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return undefined;
  return name.slice(dot + 1).toLowerCase();
}

function resemblesHtml(bytes: Uint8Array): boolean {
  const preview = new TextDecoder().decode(bytes.slice(0, 4_096)).trimStart().toLowerCase();
  return (
    preview.startsWith("<!doctype html") ||
    preview.startsWith("<html") ||
    preview.startsWith("<?xml") ||
    /<(?:head|body|main|article)(?:\s|>)/u.test(preview.slice(0, 1_024))
  );
}

function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
}

function isRtf(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.slice(0, 16)).trimStart().startsWith("{\\rtf");
}

function resourceKind(format: Format): StructuredResourceKindV1 {
  switch (format) {
    case Format.pdf:
      return "pdf_document";
    case Format.doc:
    case Format.docx:
      return "word_document";
    case Format.ppt:
    case Format.pptx:
      return "presentation";
    case Format.xlsx:
      return "spreadsheet";
    case Format.odt:
      return "opendocument_text";
    case Format.odp:
      return "opendocument_presentation";
    case Format.ods:
      return "opendocument_spreadsheet";
    case Format.rtf:
      return "rich_text_document";
    case Format.epub:
      return "epub_document";
    case Format.csv:
      return "csv_document";
    default:
      return "unknown_document";
  }
}

function documentDecision(input: {
  contentType?: string;
  format: Format;
  extension?: string;
  fileNameHint?: string;
  limitations: string[];
}): ContentRouteDecision {
  return {
    route: "anydoc_document_parser",
    resourceKind: resourceKind(input.format),
    parserProviderId: "anydoc_document_parser",
    ...(input.contentType === undefined ? {} : { declaredContentType: input.contentType }),
    detectedFormat: input.format,
    ...(input.extension === undefined ? {} : { detectedExtension: input.extension }),
    ...(input.fileNameHint === undefined ? {} : { originalFileNameHint: input.fileNameHint }),
    limitations: input.limitations,
  };
}

export function routeFetchedContent(input: ContentRouteInput): ContentRouteDecision {
  const contentType = normalizedType(input.contentType);
  const fileNameHint = fileNameFromDisposition(input.contentDisposition);
  const dispositionExtension = extensionFromName(fileNameHint);
  const urlExtension = extensionFromName(new URL(input.finalUrl).pathname);
  const extension = dispositionExtension ?? urlExtension;
  const detected = formatFromBytes(input.bytes);
  const extensionFormat = extension === undefined ? null : formatFromExtension(extension);
  const html = resemblesHtml(input.bytes);
  const limitations: string[] = [];

  if (HTML_TYPES.has(contentType ?? "") && detected !== null && detected !== Format.csv) {
    limitations.push(
      `Declared Content-Type ${contentType ?? "unknown"} did not match detected ${detected} document bytes.`,
    );
  }
  if (contentType !== undefined && DOCUMENT_TYPES.has(contentType) && html) {
    return {
      route: "manual_required",
      resourceKind: "html_page",
      parserProviderId: "basic_html_structurer",
      declaredContentType: contentType,
      ...(extension === undefined ? {} : { detectedExtension: extension }),
      ...(fileNameHint === undefined ? {} : { originalFileNameHint: fileNameHint }),
      failureCode: "DOCUMENT_CONTENT_TYPE_MISMATCH",
      safeFailureMessage:
        "The response declared a document type but contained HTML, possibly an access or challenge page.",
      limitations: [
        "The declared document type was not trusted because the response body resembled HTML.",
      ],
    };
  }
  if (html) {
    return {
      route: "html_structurer",
      resourceKind: "html_page",
      parserProviderId: "basic_html_structurer",
      ...(contentType === undefined ? {} : { declaredContentType: contentType }),
      ...(extension === undefined ? {} : { detectedExtension: extension }),
      ...(fileNameHint === undefined ? {} : { originalFileNameHint: fileNameHint }),
      limitations,
    };
  }
  if (detected !== null) {
    if (contentType === "application/octet-stream") {
      limitations.push(
        `Declared Content-Type ${contentType} was generic; verified ${detected} bytes controlled routing.`,
      );
    } else if (contentType !== undefined && !DOCUMENT_TYPES.has(contentType)) {
      limitations.push(
        `Declared Content-Type ${contentType} was untrusted; verified ${detected} bytes controlled routing.`,
      );
    }
    return documentDecision({
      ...(contentType === undefined ? {} : { contentType }),
      format: detected,
      ...(extension === undefined ? {} : { extension }),
      ...(fileNameHint === undefined ? {} : { fileNameHint }),
      limitations,
    });
  }
  if (CSV_TYPES.has(contentType ?? "") || extensionFormat === Format.csv) {
    const csvFormat = formatFromExtension("csv");
    if (csvFormat === null) {
      return {
        route: "unsupported",
        resourceKind: "csv_document",
        parserProviderId: "anydoc_document_parser",
        ...(contentType === undefined ? {} : { declaredContentType: contentType }),
        failureCode: "DOCUMENT_FORMAT_UNDETECTED",
        safeFailureMessage: "CSV format support was unavailable in the configured parser.",
        limitations: ["CSV routing requires explicit parser support."],
      };
    }
    return documentDecision({
      ...(contentType === undefined ? {} : { contentType }),
      format: csvFormat,
      ...(extension === undefined ? {} : { extension }),
      ...(fileNameHint === undefined ? {} : { fileNameHint }),
      limitations: [
        ...limitations,
        "CSV has no reliable binary signature; routing used a trusted type or filename hint.",
      ],
    });
  }
  if (
    contentType !== undefined &&
    (UNSUPPORTED_TYPES.test(contentType) || UNSAFE_ARCHIVE_TYPES.has(contentType))
  ) {
    return {
      route: "unsupported",
      resourceKind: "unknown_document",
      parserProviderId: "anydoc_document_parser",
      declaredContentType: contentType,
      ...(extension === undefined ? {} : { detectedExtension: extension }),
      ...(fileNameHint === undefined ? {} : { originalFileNameHint: fileNameHint }),
      failureCode: "DOCUMENT_FORMAT_UNSUPPORTED",
      safeFailureMessage: "The public resource is not a supported document format.",
      limitations: ["Images, audio, video, executables, and unrelated archives are not parsed."],
    };
  }
  if (isPdf(input.bytes) || isRtf(input.bytes)) {
    return {
      route: "manual_required",
      resourceKind: isPdf(input.bytes) ? "pdf_document" : "rich_text_document",
      parserProviderId: "anydoc_document_parser",
      ...(contentType === undefined ? {} : { declaredContentType: contentType }),
      failureCode: "DOCUMENT_BINARY_SIGNATURE_INVALID",
      safeFailureMessage: "The document signature could not be verified consistently.",
      limitations: ["The resource signature was inconsistent with the supported parser detector."],
    };
  }
  return {
    route: "unsupported",
    resourceKind: "unknown_document",
    parserProviderId: "anydoc_document_parser",
    ...(contentType === undefined ? {} : { declaredContentType: contentType }),
    ...(extension === undefined ? {} : { detectedExtension: extension }),
    ...(fileNameHint === undefined ? {} : { originalFileNameHint: fileNameHint }),
    failureCode:
      contentType === undefined ? "DOCUMENT_FORMAT_UNDETECTED" : "DOCUMENT_FORMAT_UNSUPPORTED",
    safeFailureMessage: "The public resource format could not be safely identified as supported.",
    limitations: [
      extensionFormat === null && extension !== undefined
        ? `The .${extension} filename hint did not identify a supported format.`
        : "No trusted supported-document signature was detected.",
    ],
  };
}
