import { parse } from "node-html-parser";
import type { PublicHtmlFetchResult } from "../fetch/index.js";
import type { PublicUrlSafetyValidator } from "../security/index.js";
import type { ExtractionConfiguration } from "../config/index.js";
import type { ExtractionTypeV1, JsonLdEntityV1, PageMetadataV1 } from "../contracts/index.js";
import { decodeHtml } from "./html-decoder.js";
import { sanitizeHtmlRoot } from "./content-sanitizer.js";
import { extractJsonLd, extractJsonLdValues } from "./json-ld-extractor.js";
import { extractMainText, type MainTextExtraction } from "./main-text-extractor.js";
import { extractPageMetadata } from "./metadata-extractor.js";

export interface ExtractedPage {
  metadata?: PageMetadataV1;
  text?: MainTextExtraction;
  structuredData?: JsonLdEntityV1[];
  extractionTypes: ExtractionTypeV1[];
  confidence: number;
  limitations: string[];
}

export class BasicPublicHtmlExtractor {
  constructor(
    private readonly configuration: ExtractionConfiguration,
    private readonly validator: PublicUrlSafetyValidator,
  ) {}

  async extract(fetchResult: PublicHtmlFetchResult, signal?: AbortSignal): Promise<ExtractedPage> {
    const decoded = decodeHtml(fetchResult.body, fetchResult.contentType);
    const limitations = [...decoded.limitations, ...fetchResult.warnings];
    const isDirectJsonLd =
      fetchResult.contentType?.toLowerCase().includes("application/ld+json") === true;
    if (isDirectJsonLd) {
      const jsonLd = extractJsonLdValues([{ value: decoded.text, blockIndex: 0 }]);
      return {
        ...(jsonLd.entities.length === 0 ? {} : { structuredData: jsonLd.entities }),
        extractionTypes: jsonLd.entities.length === 0 ? [] : ["json_ld"],
        confidence: jsonLd.entities.length === 0 ? 0 : 0.75,
        limitations: [...limitations, ...jsonLd.limitations],
      };
    }
    let root;
    try {
      root = parse(decoded.text, { comment: false });
    } catch {
      return {
        extractionTypes: [],
        confidence: 0,
        limitations: [...limitations, "HTML parsing failed."],
      };
    }
    const jsonLd = extractJsonLd(root);
    sanitizeHtmlRoot(root);
    const text = extractMainText(
      root,
      this.configuration.maximumTextCharacters,
      this.configuration.minimumUsefulCharacters,
    );
    const metadata = await extractPageMetadata(
      root,
      fetchResult.finalUrl,
      jsonLd.entities,
      async (value) => {
        try {
          return (await this.validator.validate(value, signal)).canonicalUrl;
        } catch {
          return undefined;
        }
      },
    );
    const extractionTypes: ExtractionTypeV1[] = [];
    if (metadata !== undefined) extractionTypes.push("page_metadata");
    if (text !== undefined) extractionTypes.push("page_text");
    if (jsonLd.entities.length > 0) extractionTypes.push("json_ld");
    const confidenceValues = [
      metadata === undefined ? 0 : 0.65,
      text?.confidence ?? 0,
      jsonLd.entities.length > 0 ? 0.8 : 0,
    ].filter((value) => value > 0);
    return {
      ...(metadata === undefined ? {} : { metadata }),
      ...(text === undefined ? {} : { text }),
      ...(jsonLd.entities.length === 0 ? {} : { structuredData: jsonLd.entities }),
      extractionTypes,
      confidence:
        confidenceValues.length === 0
          ? 0
          : Number(
              (
                confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length
              ).toFixed(3),
            ),
      limitations: [
        ...limitations,
        ...jsonLd.limitations,
        ...(text?.limitations ?? []),
        ...(text === undefined
          ? ["Visible text was below the configured useful-content threshold."]
          : []),
      ],
    };
  }
}
