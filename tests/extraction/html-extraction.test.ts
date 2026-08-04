/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import {
  BasicPublicHtmlExtractor,
  PublicUrlSafetyValidator,
  decodeHtml,
  extractMainText,
  parseExtractionConfiguration,
  sanitizeHtmlRoot,
  sha256Hex,
} from "../../src/extraction/index.js";
import { StaticPublicDnsResolver, usefulHtml } from "./test-helpers.js";

const configuration = parseExtractionConfiguration({
  DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
  DISCOVERY_EXTRACTION_MIN_USEFUL_CHARACTERS: "100",
  DISCOVERY_EXTRACTION_MAX_TEXT_CHARACTERS: "50000",
});

function fetchResult(html: string, contentType = "text/html; charset=utf-8") {
  return {
    requestedUrl: "https://example.com/article",
    finalUrl: "https://example.com/article",
    statusCode: 200,
    contentType,
    downloadedBytes: Buffer.byteLength(html),
    redirectCount: 0,
    attempts: 1,
    durationMs: 1,
    fetchedAt: "2026-08-01T00:00:00.000Z",
    body: new TextEncoder().encode(html),
    robotsDecision: "allowed" as const,
    warnings: [],
  };
}

function extractor() {
  return new BasicPublicHtmlExtractor(
    configuration,
    new PublicUrlSafetyValidator(new StaticPublicDnsResolver()),
  );
}

describe("C1-I character decoding", () => {
  it("uses Content-Type charset when available", () => {
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0xe9]);
    const decoded = decodeHtml(bytes, "text/html; charset=windows-1252");
    expect(decoded.text).toBe("café");
    expect(decoded.fallbackUsed).toBe(false);
  });

  it("uses HTML meta charset when the header omits it", () => {
    const text = '<meta charset="utf-8"><p>こんにちは</p>';
    expect(decodeHtml(new TextEncoder().encode(text), "text/html").text).toContain("こんにちは");
  });

  it("falls back without crashing for an unsupported charset", () => {
    const decoded = decodeHtml(
      new TextEncoder().encode("<p>Hello</p>"),
      "text/html; charset=x-made-up",
    );
    expect(decoded.text).toContain("Hello");
    expect(decoded.fallbackUsed).toBe(true);
    expect(decoded.limitations).toHaveLength(1);
  });
});

describe("C1-I inert HTML sanitization and visible text", () => {
  it("extracts article content and removes navigation, footer, scripts, and forms", async () => {
    const page = await extractor().extract(fetchResult(usefulHtml));
    expect(page.text?.extractionMethod).toBe("article_element");
    expect(page.text?.content).toContain("manual bottleneck");
    expect(page.text?.content).not.toMatch(/Home Pricing Login|Copyright|newsletter signup/u);
    expect(page.extractionTypes).toEqual(
      expect.arrayContaining(["page_metadata", "page_text", "json_ld"]),
    );
  });

  it("uses main element fallback", () => {
    const root = sanitizeHtmlRoot(
      parse(
        `<html><body><main><h1>Main</h1><p>${"Meaningful text. ".repeat(30)}</p></main></body></html>`,
      ),
    );
    expect(extractMainText(root, 50_000, 100)?.extractionMethod).toBe("main_element");
  });

  it("uses semantic content container fallback", () => {
    const root = sanitizeHtmlRoot(
      parse(
        `<html><body><div class="entry-content"><p>${"Article sentence. ".repeat(30)}</p></div></body></html>`,
      ),
    );
    expect(extractMainText(root, 50_000, 100)?.extractionMethod).toBe("semantic_content_container");
  });

  it("uses cleaned body fallback for malformed sparse HTML", () => {
    const root = sanitizeHtmlRoot(parse(`<body><p>${"Sparse text. ".repeat(25)}`));
    const result = extractMainText(root, 50_000, 100);
    expect(result?.content).toContain("Sparse text");
  });

  it("removes hidden and aria-hidden text", () => {
    const root = sanitizeHtmlRoot(
      parse(
        `<main><p>${"Visible content. ".repeat(20)}</p><p hidden>Secret hidden</p><p aria-hidden="true">Aria hidden</p><p style="display:none">CSS hidden</p></main>`,
      ),
    );
    const result = extractMainText(root, 50_000, 100)!;
    expect(result.content).not.toMatch(/Secret hidden|Aria hidden|CSS hidden/u);
  });

  it("preserves headings, lists, blockquotes, and table text", () => {
    const root = sanitizeHtmlRoot(
      parse(
        `<article><h1>Heading</h1><p>${"Paragraph content. ".repeat(12)}</p><ul><li>List item</li></ul><blockquote>Quoted evidence</blockquote><table><tr><th>Metric</th><td>42</td></tr></table></article>`,
      ),
    );
    const result = extractMainText(root, 50_000, 100)!;
    expect(result.content).toMatch(/Heading|List item|Quoted evidence|Metric|42/u);
  });

  it("returns no text below the useful threshold", () => {
    const root = sanitizeHtmlRoot(parse("<main><p>Too thin.</p></main>"));
    expect(extractMainText(root, 50_000, 200)).toBeUndefined();
  });

  it("truncates long text at a stable boundary and records the limitation", () => {
    const root = sanitizeHtmlRoot(
      parse(`<article><p>${"A complete meaningful sentence. ".repeat(500)}</p></article>`),
    );
    const first = extractMainText(root, 1_000, 100)!;
    const second = extractMainText(root, 1_000, 100)!;
    expect(first.truncated).toBe(true);
    expect(first.content.length).toBeLessThanOrEqual(1_000);
    expect(first.contentHash).toBe(sha256Hex(first.content));
    expect(first).toEqual(second);
  });

  it("normalizes Unicode and control characters deterministically", () => {
    const root = sanitizeHtmlRoot(
      parse(`<article><p>${"Ｆｕｌｌｗｉｄｔｈ text\u0007. ".repeat(20)}</p></article>`),
    );
    const result = extractMainText(root, 50_000, 100)!;
    expect(result.content).toContain("Fullwidth text");
    expect(result.content).not.toContain("\u0007");
  });
});

describe("C1-I deterministic metadata extraction", () => {
  it("uses Open Graph title before document title and h1", async () => {
    const html = `<html lang="en"><head><title>Document title</title><meta property="og:title" content="OG title"><meta name="description" content="Meta description"><meta property="og:description" content="OG description"><meta property="og:url" content="/canonical"><meta property="og:site_name" content="OG Site"><meta property="article:author" content="Author"><meta property="article:published_time" content="2026-07-01"></head><body><main><h1>H1 title</h1><p>${"Useful content. ".repeat(30)}</p></main></body></html>`;
    const page = await extractor().extract(fetchResult(html));
    expect(page.metadata).toMatchObject({
      title: "OG title",
      description: "Meta description",
      canonicalUrl: "https://example.com/canonical",
      author: "Author",
      siteName: "OG Site",
      language: "en",
      publishedAt: "2026-07-01T00:00:00.000Z",
    });
  });

  it("falls back from document title to h1", async () => {
    const html = `<main><h1>Only H1</h1><p>${"Useful content. ".repeat(30)}</p></main>`;
    const page = await extractor().extract(fetchResult(html));
    expect(page.metadata?.title).toBe("Only H1");
  });

  it("ignores an unsafe canonical URL", async () => {
    const html = `<head><link rel="canonical" href="http://127.0.0.1/private"></head><main><h1>Title</h1><p>${"Useful content. ".repeat(30)}</p></main>`;
    const page = await extractor().extract(fetchResult(html));
    expect(page.metadata?.canonicalUrl).toBeUndefined();
  });

  it("does not fabricate publication or modification dates", async () => {
    const html = `<main><h1>Title</h1><p>${"Useful content. ".repeat(30)}</p></main>`;
    const page = await extractor().extract(fetchResult(html));
    expect(page.metadata).not.toHaveProperty("publishedAt");
    expect(page.metadata).not.toHaveProperty("modifiedAt");
  });
});
