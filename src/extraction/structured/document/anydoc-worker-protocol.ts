import { z } from "zod";
import {
  ExtractionQualityV1Schema,
  StructuredAssetMetadataV1Schema,
  StructuredFootnoteV1Schema,
  StructuredLinkV1Schema,
  StructuredSectionV1Schema,
  StructuredSourceMetadataV1Schema,
  StructuredTableV1Schema,
} from "../contracts/index.js";

export const AnyDocWorkerRequestV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    requestId: z.string().min(1),
    itemId: z.string().min(1),
    inputFilePath: z.string().min(1),
    formatHint: z.string().min(1).optional(),
    originalFileNameHint: z.string().min(1).max(1_024).optional(),
    maximumMarkdownCharacters: z.number().int().min(10_000).max(1_000_000),
    maximumSections: z.number().int().positive().max(10_000),
    maximumTables: z.number().int().positive().max(1_000),
    maximumLinks: z.number().int().positive().max(50_000),
    maximumFootnotes: z.number().int().positive().max(10_000),
    maximumAssets: z.number().int().positive().max(10_000),
    maximumTableRows: z.number().int().positive().max(10_000),
    maximumTableColumns: z.number().int().positive().max(500),
    maximumTableCellCharacters: z.number().int().positive().max(100_000),
    maximumTableCells: z.number().int().positive().max(1_000_000),
  })
  .strict();
export type AnyDocWorkerRequestV1 = z.infer<typeof AnyDocWorkerRequestV1Schema>;

const NormalizedDocumentSchema = z
  .object({
    metadata: StructuredSourceMetadataV1Schema,
    sections: z.array(StructuredSectionV1Schema).max(10_000),
    tables: z.array(StructuredTableV1Schema).max(1_000),
    links: z.array(StructuredLinkV1Schema).max(50_000),
    footnotes: z.array(StructuredFootnoteV1Schema).max(10_000),
    assets: z.array(StructuredAssetMetadataV1Schema).max(10_000),
  })
  .strict();

export const AnyDocWorkerResponseV1Schema = z
  .object({
    schemaVersion: z.literal("1.0"),
    requestId: z.string().min(1),
    itemId: z.string().min(1),
    success: z.boolean(),
    detectedFormat: z.string().min(1).optional(),
    markdown: z.string().min(1).max(1_000_000).optional(),
    markdownTruncated: z.boolean().optional(),
    normalizedDocument: NormalizedDocumentSchema.optional(),
    quality: ExtractionQualityV1Schema.optional(),
    failureCode: z.string().min(1).optional(),
    safeFailureMessage: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.success && (value.markdown === undefined || value.quality === undefined)) {
      context.addIssue({
        code: "custom",
        path: ["success"],
        message: "Successful worker responses require Markdown and quality.",
      });
    }
    if (!value.success && value.failureCode === undefined) {
      context.addIssue({
        code: "custom",
        path: ["failureCode"],
        message: "Failed worker responses require failureCode.",
      });
    }
  });
export type AnyDocWorkerResponseV1 = z.infer<typeof AnyDocWorkerResponseV1Schema>;
