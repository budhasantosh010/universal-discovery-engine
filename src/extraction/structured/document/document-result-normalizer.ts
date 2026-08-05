import {
  BlockKind,
  CellSlotKind,
  ImageSourceKind,
  InlineKind,
  formatFromBytes,
  formatFromExtension,
  toDocument,
  toMarkdownBytes,
  type Block,
  type Document,
  type Format,
  type Inline,
} from "@firecrawl/anydoc";
import { basename } from "node:path";
import { sha256Hex } from "../../contracts/index.js";
import type { StructuredAssetMetadataV1, StructuredSourceMetadataV1 } from "../contracts/index.js";
import { parseMarkdownStructure } from "../normalization/index.js";
import { evaluateExtractionQuality } from "../quality/index.js";
import type { AnyDocWorkerRequestV1, AnyDocWorkerResponseV1 } from "./anydoc-worker-protocol.js";

function resolvedFormat(bytes: Uint8Array, formatHint?: string): Format | undefined {
  const detected = formatFromBytes(bytes);
  if (detected !== null) return detected;
  if (formatHint === undefined) return undefined;
  return formatFromExtension(formatHint) ?? undefined;
}

function visitInlines(
  inlines: readonly Inline[] | undefined,
  visitor: (inline: Inline) => void,
): void {
  for (const inline of inlines ?? []) {
    visitor(inline);
    visitInlines(inline.content, visitor);
  }
}

function visitBlocks(blocks: readonly Block[], visitor: (block: Block) => void): void {
  for (const block of blocks) {
    visitor(block);
    visitInlines(block.content, () => undefined);
    for (const item of block.list?.items ?? []) visitBlocks(item.blocks, visitor);
    for (const row of block.table?.grid ?? []) {
      for (const slot of row) {
        if (slot.kind === CellSlotKind.origin && slot.cell !== undefined)
          visitBlocks(slot.cell.blocks, visitor);
      }
    }
    visitBlocks(block.blocks ?? [], visitor);
  }
}

function assetAltText(document: Document): Map<number, string> {
  const values = new Map<number, string>();
  const inspectInline = (inline: Inline) => {
    if (
      inline.kind === InlineKind.image &&
      inline.source?.kind === ImageSourceKind.asset &&
      inline.source.assetId !== undefined
    ) {
      const alt = inline.alt?.trim();
      if (alt !== undefined && alt.length > 0 && !values.has(inline.source.assetId)) {
        values.set(inline.source.assetId, alt.slice(0, 10_000));
      }
    }
    visitInlines(inline.content, inspectInline);
  };
  const inspectBlock = (block: Block) => {
    visitInlines(block.content, inspectInline);
  };
  visitBlocks(document.blocks, inspectBlock);
  return values;
}

function normalizedAssets(
  document: Document | undefined,
  itemId: string,
  maximumAssets: number,
): StructuredAssetMetadataV1[] {
  if (document === undefined) return [];
  const altById = assetAltText(document);
  return document.assets.slice(0, maximumAssets).map((asset, index) => {
    const hash = sha256Hex(asset.data);
    const fileNameHint = basename(asset.originPart.replace(/\\/gu, "/"));
    return {
      assetId: `asset_${sha256Hex(`${itemId}\n${String(index)}\n${asset.mediaType}\n${asset.originPart}\n${hash}`)}`,
      mediaType: asset.mediaType,
      ...(fileNameHint.length === 0 ? {} : { fileNameHint: fileNameHint.slice(0, 1_024) }),
      ...(altById.get(asset.id) === undefined ? {} : { altText: altById.get(asset.id) }),
      byteLength: asset.data.byteLength,
      contentHash: hash,
      relationship: "embedded" as const,
      persisted: false as const,
      limitations: [
        "Embedded asset bytes were hashed for bounded metadata and immediately discarded.",
        "Images and embedded objects were not opened, converted, executed, or OCR-processed.",
      ],
    };
  });
}

function mergedCellFlags(document: Document | undefined): boolean[] {
  if (document === undefined) return [];
  const flags: boolean[] = [];
  visitBlocks(document.blocks, (block) => {
    if (block.kind !== BlockKind.table || block.table === undefined) return;
    flags.push(
      block.table.grid.some((row) =>
        row.some(
          (slot) =>
            slot.kind === CellSlotKind.covered ||
            (slot.cell !== undefined && (slot.cell.colSpan > 1 || slot.cell.rowSpan > 1)),
        ),
      ),
    );
  });
  return flags;
}

function sourceMetadata(request: AnyDocWorkerRequestV1): StructuredSourceMetadataV1 {
  return {
    ...(request.originalFileNameHint === undefined
      ? {}
      : { originalFileNameHint: request.originalFileNameHint }),
  };
}

export async function convertAnyDocBytes(input: {
  request: AnyDocWorkerRequestV1;
  bytes: Uint8Array;
}): Promise<AnyDocWorkerResponseV1> {
  const format = resolvedFormat(input.bytes, input.request.formatHint);
  const markdown = await toMarkdownBytes(input.bytes, format);
  const pdfFormat = formatFromExtension("pdf");
  const isPdf = format !== undefined && pdfFormat !== null && format === pdfFormat;
  const document =
    format === undefined || isPdf ? undefined : await toDocument(input.bytes, format);
  const structure = parseMarkdownStructure({
    structuredContentItemId: input.request.itemId,
    markdown,
    limits: {
      maximumMarkdownCharacters: input.request.maximumMarkdownCharacters,
      maximumSections: input.request.maximumSections,
      maximumTables: input.request.maximumTables,
      maximumLinks: input.request.maximumLinks,
      maximumFootnotes: input.request.maximumFootnotes,
      maximumTableRows: input.request.maximumTableRows,
      maximumTableColumns: input.request.maximumTableColumns,
      maximumTableCellCharacters: input.request.maximumTableCellCharacters,
      maximumTableCells: input.request.maximumTableCells,
    },
  });
  const mergeFlags = mergedCellFlags(document);
  const tables = structure.tables.map((table, index) =>
    mergeFlags[index] === true
      ? {
          ...table,
          hasMergedCells: true,
          limitations: [
            ...table.limitations,
            "The source table contained merged cells; covered positions are not duplicated as data.",
          ],
        }
      : table,
  );
  const assets = normalizedAssets(document, input.request.itemId, input.request.maximumAssets);
  const assetLimitReached = (document?.assets.length ?? 0) > input.request.maximumAssets;
  const quality = evaluateExtractionQuality({
    markdown: structure.markdown,
    sections: structure.sections,
    tableCount: tables.length,
    footnoteCount: structure.footnotes.length,
    linkCount: structure.links.length,
    assetCount: assets.length,
    truncated: structure.truncated || assetLimitReached,
    parserWarnings: [
      ...structure.limitations,
      ...(assetLimitReached ? ["The document exceeded the configured asset metadata limit."] : []),
      ...(isPdf
        ? ["PDF reading order and table reconstruction may be incomplete; OCR is not performed."]
        : []),
    ],
  });
  return {
    schemaVersion: "1.0",
    requestId: input.request.requestId,
    itemId: input.request.itemId,
    success: true,
    ...(format === undefined ? {} : { detectedFormat: format }),
    markdown: structure.markdown,
    markdownTruncated: structure.truncated,
    normalizedDocument: {
      metadata: sourceMetadata(input.request),
      sections: structure.sections,
      tables,
      links: structure.links,
      footnotes: structure.footnotes,
      assets,
    },
    quality,
  };
}
