import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { routeFetchedContent } from "../../../src/extraction/index.js";

const bytes = async (path: string) => new Uint8Array(await readFile(resolve(path)));

describe("structured content routing", () => {
  it("routes HTML by credible bytes and rejects a declared PDF challenge body", () => {
    const html = new TextEncoder().encode(
      "<!doctype html><html><body><main>Useful content</main></body></html>",
    );
    expect(
      routeFetchedContent({
        bytes: html,
        contentType: "text/html",
        finalUrl: "https://example.com/a",
      }),
    ).toMatchObject({ route: "html_structurer", resourceKind: "html_page" });
    expect(
      routeFetchedContent({
        bytes: html,
        contentType: "application/pdf",
        finalUrl: "https://example.com/a.pdf",
      }),
    ).toMatchObject({ route: "manual_required", failureCode: "DOCUMENT_CONTENT_TYPE_MISMATCH" });
  });

  it.each([
    ["pdf", "tests/fixtures/structured/pdf/text.pdf", "pdf_document"],
    ["doc", "tests/fixtures/structured/doc/text.doc", "word_document"],
    ["docx", "tests/fixtures/structured/docx/handmade-rich.docx", "word_document"],
    ["ppt", "tests/fixtures/structured/ppt/pres.ppt", "presentation"],
    ["pptx", "tests/fixtures/structured/pptx/handmade-order.pptx", "presentation"],
    ["xls", "tests/fixtures/structured/xls/sheet.xls", "spreadsheet"],
    ["xlsx", "tests/fixtures/structured/xlsx/handmade-merged.xlsx", "spreadsheet"],
    ["odt", "tests/fixtures/structured/odt/text.odt", "opendocument_text"],
    ["ods", "tests/fixtures/structured/ods/sheet.ods", "opendocument_spreadsheet"],
    ["odp", "tests/fixtures/structured/odp/pres.odp", "opendocument_presentation"],
    ["rtf", "tests/fixtures/structured/rtf/text.rtf", "rich_text_document"],
    ["epub", "tests/fixtures/structured/epub/handmade-features.epub", "epub_document"],
  ] as const)(
    "routes verified %s bytes independently of extension",
    async (_format, path, resourceKind) => {
      const decision = routeFetchedContent({
        bytes: await bytes(path),
        contentType: "application/octet-stream",
        finalUrl: "https://example.com/wrong.bin",
      });
      expect(decision).toMatchObject({ route: "anydoc_document_parser", resourceKind });
      expect(decision.limitations.join(" ")).toMatch(/verified|untrusted/iu);
    },
  );

  it("routes CSV only with a trusted hint", async () => {
    const csv = await bytes("tests/fixtures/structured/csv/handmade-quoted.csv");
    expect(
      routeFetchedContent({
        bytes: csv,
        contentType: "text/csv",
        finalUrl: "https://example.com/data",
      }),
    ).toMatchObject({ route: "anydoc_document_parser", resourceKind: "csv_document" });
    expect(
      routeFetchedContent({
        bytes: csv,
        contentType: "text/plain",
        finalUrl: "https://example.com/data",
      }),
    ).toMatchObject({ route: "unsupported" });
  });

  it("does not treat unsupported archives or media as documents", () => {
    expect(
      routeFetchedContent({
        bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]),
        contentType: "application/zip",
        finalUrl: "https://example.com/archive.zip",
      }),
    ).toMatchObject({ route: "unsupported" });
    expect(
      routeFetchedContent({
        bytes: new Uint8Array([0xff, 0xd8, 0xff]),
        contentType: "image/jpeg",
        finalUrl: "https://example.com/image.jpg",
      }),
    ).toMatchObject({ route: "unsupported", failureCode: "DOCUMENT_FORMAT_UNSUPPORTED" });
  });
});
