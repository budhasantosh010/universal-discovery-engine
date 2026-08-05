import { parse, type HTMLElement } from "node-html-parser";
import type { PublicResourceFetchResult } from "../../fetch/index.js";
import { deterministicStructuredContentItemId, sha256Hex } from "../../contracts/index.js";
import { decodeHtml } from "../../html/html-decoder.js";
import { sanitizeHtmlRoot } from "../../html/content-sanitizer.js";
import { extractJsonLd } from "../../html/json-ld-extractor.js";
import { selectMainContent } from "../../html/main-text-extractor.js";
import { extractPageMetadata } from "../../html/metadata-extractor.js";
import type { PublicUrlSafetyValidator } from "../../security/index.js";
import type { StructuredContentConfiguration } from "../config/index.js";
import type {
  ExtractionQualityV1,
  StructuredAssetMetadataV1,
  StructuredSourceMetadataV1,
} from "../contracts/index.js";
import { parseMarkdownStructure } from "../normalization/index.js";
import { evaluateExtractionQuality } from "../quality/index.js";
import { renderSanitizedHtmlToGfm } from "./html-markdown-renderer.js";

export interface StructuredHtmlParseResult {
  structuredContentItemId: string;
  metadata: StructuredSourceMetadataV1;
  markdown: string;
  markdownTruncated: boolean;
  sections: ReturnType<typeof parseMarkdownStructure>["sections"];
  tables: ReturnType<typeof parseMarkdownStructure>["tables"];
  links: ReturnType<typeof parseMarkdownStructure>["links"];
  footnotes: ReturnType<typeof parseMarkdownStructure>["footnotes"];
  assets: StructuredAssetMetadataV1[];
  quality: ExtractionQualityV1;
  limitations: string[];
}

function markTaskInputs(root: HTMLElement): void {
  for (const item of root.querySelectorAll("li")) {
    const checkbox = item.querySelector("input[type='checkbox']");
    if (checkbox === null) continue;
    item.setAttribute(
      "data-structured-task",
      checkbox.hasAttribute("checked") ? "checked" : "unchecked",
    );
  }
}

function metadataFromPage(
  metadata: Awaited<ReturnType<typeof extractPageMetadata>>,
): StructuredSourceMetadataV1 {
  if (metadata === undefined) return {};
  return {
    ...(metadata.title === undefined ? {} : { title: metadata.title }),
    ...(metadata.description === undefined ? {} : { description: metadata.description }),
    ...(metadata.author === undefined ? {} : { authorNames: [metadata.author] }),
    ...(metadata.siteName === undefined ? {} : { publisherName: metadata.siteName }),
    ...(metadata.language === undefined ? {} : { language: metadata.language }),
    ...(metadata.publishedAt === undefined ? {} : { publishedAt: metadata.publishedAt }),
    ...(metadata.modifiedAt === undefined ? {} : { modifiedAt: metadata.modifiedAt }),
  };
}

function externalAssetMetadata(
  root: HTMLElement,
  itemId: string,
  maximumAssets: number,
): StructuredAssetMetadataV1[] {
  return root
    .querySelectorAll("img")
    .slice(0, maximumAssets)
    .map((image, index) => {
      const alt = image.getAttribute("alt")?.trim();
      const src = image.getAttribute("src")?.trim();
      let fileNameHint: string | undefined;
      if (src !== undefined) {
        try {
          fileNameHint =
            new URL(src, "https://asset.invalid/").pathname.split("/").at(-1) || undefined;
        } catch {
          fileNameHint = undefined;
        }
      }
      return {
        assetId: `asset_${sha256Hex(`${itemId}\n${String(index)}\n${alt ?? ""}\n${fileNameHint ?? ""}`)}`,
        ...(fileNameHint === undefined ? {} : { fileNameHint: fileNameHint.slice(0, 1_024) }),
        ...(alt === undefined || alt.length === 0 ? {} : { altText: alt.slice(0, 10_000) }),
        relationship: src?.startsWith("http") === true ? "external" : "linked",
        persisted: false,
        limitations: [
          "HTML image bytes were not downloaded, persisted, analyzed, or OCR-processed.",
        ],
      };
    });
}

export async function parseStructuredHtml(input: {
  requestId: string;
  sourceResultId: string;
  frontierItemId: string;
  fetchResult: PublicResourceFetchResult;
  configuration: StructuredContentConfiguration;
  validator: PublicUrlSafetyValidator;
  signal?: AbortSignal;
}): Promise<StructuredHtmlParseResult> {
  const decoded = decodeHtml(input.fetchResult.body, input.fetchResult.contentType);
  const root = parse(decoded.text, { comment: false });
  const jsonLd = extractJsonLd(root);
  markTaskInputs(root);
  sanitizeHtmlRoot(root);
  const candidate = selectMainContent(root);
  const itemId = deterministicStructuredContentItemId({
    requestId: input.requestId,
    sourceResultId: input.sourceResultId,
    frontierItemId: input.frontierItemId,
    canonicalUrl: input.fetchResult.finalUrl,
    parserProviderId: "basic_html_structurer",
    parserVersion: input.configuration.htmlMarkdownRendererVersion,
  });
  const rendered = renderSanitizedHtmlToGfm(candidate.node);
  const structure = parseMarkdownStructure({
    structuredContentItemId: itemId,
    markdown: rendered.markdown,
    limits: {
      maximumMarkdownCharacters: input.configuration.maximumMarkdownCharactersPerResource,
      maximumSections: input.configuration.maximumSectionsPerResource,
      maximumTables: input.configuration.maximumTablesPerResource,
      maximumLinks: input.configuration.maximumLinksPerResource,
      maximumFootnotes: input.configuration.maximumFootnotesPerResource,
      maximumTableRows: input.configuration.maximumTableRows,
      maximumTableColumns: input.configuration.maximumTableColumns,
      maximumTableCellCharacters: input.configuration.maximumTableCellCharacters,
      maximumTableCells: input.configuration.maximumTableCellsPerResource,
    },
  });
  const tables = structure.tables.map((table, index) =>
    rendered.mergedTableFlags[index] === true
      ? {
          ...table,
          hasMergedCells: true,
          limitations: [
            ...table.limitations,
            "The source HTML table contained merged cells; covered positions are not duplicated.",
          ],
        }
      : table,
  );
  const pageMetadata = await extractPageMetadata(
    root,
    input.fetchResult.finalUrl,
    jsonLd.entities,
    async (value) => {
      try {
        return (await input.validator.validate(value, input.signal)).canonicalUrl;
      } catch {
        return undefined;
      }
    },
  );
  const assets = externalAssetMetadata(
    candidate.node,
    itemId,
    input.configuration.maximumAssetsPerResource,
  );
  const limitations = [
    ...decoded.limitations,
    ...input.fetchResult.warnings,
    ...rendered.limitations,
    ...structure.limitations,
    ...jsonLd.limitations,
    ...(candidate.method === "cleaned_body_fallback"
      ? ["No strong semantic main-content container was available."]
      : []),
    ...(candidate.node.querySelectorAll("img,svg,canvas").length > 0
      ? ["Images, charts, SVG graphics, and canvas content were not interpreted."]
      : []),
  ];
  const quality = evaluateExtractionQuality({
    markdown: structure.markdown,
    sections: structure.sections,
    tableCount: tables.length,
    footnoteCount: structure.footnotes.length,
    linkCount: structure.links.length,
    assetCount: assets.length,
    truncated: structure.truncated,
    parserWarnings: limitations,
  });
  return {
    structuredContentItemId: itemId,
    metadata: metadataFromPage(pageMetadata),
    markdown: structure.markdown,
    markdownTruncated: structure.truncated,
    sections: structure.sections,
    tables,
    links: structure.links,
    footnotes: structure.footnotes,
    assets,
    quality,
    limitations: [...new Set(limitations)],
  };
}
