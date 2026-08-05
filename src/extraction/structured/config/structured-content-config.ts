import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";

export const StructuredContentModeSchema = z.enum(["none", "selected_resources"]);
export type StructuredContentMode = z.infer<typeof StructuredContentModeSchema>;

export const STRUCTURED_PARSER_POLICY_VERSION = "structured_parser_policy@1.0.0";
export const ANYDOC_PARSER_VERSION = "@firecrawl/anydoc@0.1.6";
export const HTML_MARKDOWN_RENDERER_VERSION = "sanitized_html_to_gfm@1.0.0";
export const EXTRACTION_QUALITY_EVALUATOR_VERSION = "extraction_quality@1.0.0";

export interface StructuredContentConfiguration {
  mode: StructuredContentMode;
  maximumResources: number;
  maximumDocumentResources: number;
  maximumDocumentBytes: number;
  documentParseTimeoutMs: number;
  documentWorkerMaximumAttempts: number;
  maximumMarkdownCharactersPerResource: number;
  maximumSectionsPerResource: number;
  maximumTablesPerResource: number;
  maximumLinksPerResource: number;
  maximumFootnotesPerResource: number;
  maximumAssetsPerResource: number;
  maximumTableRows: number;
  maximumTableColumns: number;
  maximumTableCellCharacters: number;
  maximumTableCellsPerResource: number;
  htmlMarkdownEnabled: boolean;
  anydocEnabled: boolean;
  anydocWorkerConcurrency: number;
  anydocTemporaryRoot: string;
  parserPolicyVersion: string;
  anydocVersion: string;
  htmlMarkdownRendererVersion: string;
  qualityEvaluatorVersion: string;
}

export class StructuredContentConfigurationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StructuredContentConfigurationError";
  }
}

function configured(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
): string | undefined {
  const value = environment[key]?.trim();
  return value === undefined || value.length === 0 ? undefined : value;
}

function integer(input: {
  environment: Readonly<Record<string, string | undefined>>;
  key: string;
  fallback: number;
  minimum: number;
  maximum: number;
  code: string;
}): number {
  const parsed = Number(configured(input.environment, input.key) ?? input.fallback);
  if (!Number.isInteger(parsed) || parsed < input.minimum || parsed > input.maximum) {
    throw new StructuredContentConfigurationError(
      input.code,
      `${input.key} must be an integer from ${String(input.minimum)} to ${String(input.maximum)}.`,
    );
  }
  return parsed;
}

function booleanValue(
  environment: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: boolean,
): boolean {
  const value = configured(environment, key)?.toLowerCase();
  if (value === undefined) return fallback;
  if (["true", "1", "yes"].includes(value)) return true;
  if (["false", "0", "no"].includes(value)) return false;
  throw new StructuredContentConfigurationError(
    "STRUCTURED_CONTENT_MODE_INVALID",
    `${key} must be true or false.`,
  );
}

function structuredMode(raw: string): StructuredContentMode {
  const parsed = StructuredContentModeSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new StructuredContentConfigurationError(
    "STRUCTURED_CONTENT_MODE_INVALID",
    "DISCOVERY_STRUCTURED_CONTENT_MODE must be none or selected_resources.",
  );
}

function inside(parent: string, child: string): boolean {
  const relation = relative(parent, child);
  return relation === "" || (!relation.startsWith("..") && !isAbsolute(relation));
}

function temporaryRoot(
  environment: Readonly<Record<string, string | undefined>>,
  projectRoot: string,
): string {
  const approvedRoot = resolve(projectRoot, "outputs");
  const configuredRoot = configured(environment, "DISCOVERY_ANYDOC_TEMP_ROOT");
  const candidate = resolve(configuredRoot ?? resolve(approvedRoot, ".anydoc-temp"));
  if (!inside(approvedRoot, candidate)) {
    throw new StructuredContentConfigurationError(
      "ANYDOC_TEMP_ROOT_INVALID",
      "DISCOVERY_ANYDOC_TEMP_ROOT must remain inside the project-owned outputs directory.",
    );
  }
  return candidate;
}

export function parseStructuredContentConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  modeOverride?: StructuredContentMode,
  maximumResourcesOverride?: number,
  maximumDocumentResourcesOverride?: number,
  projectRoot = process.cwd(),
): StructuredContentConfiguration {
  const mode =
    modeOverride ??
    structuredMode(configured(environment, "DISCOVERY_STRUCTURED_CONTENT_MODE") ?? "none");
  const maximumResources =
    maximumResourcesOverride ??
    integer({
      environment,
      key: "DISCOVERY_STRUCTURED_MAX_RESOURCES",
      fallback: 8,
      minimum: 1,
      maximum: 100,
      code: "STRUCTURED_CONTENT_BUDGET_INVALID",
    });
  const maximumDocumentResources =
    maximumDocumentResourcesOverride ??
    integer({
      environment,
      key: "DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES",
      fallback: 4,
      minimum: 1,
      maximum: 100,
      code: "STRUCTURED_CONTENT_BUDGET_INVALID",
    });
  if (maximumDocumentResources > maximumResources) {
    throw new StructuredContentConfigurationError(
      "STRUCTURED_CONTENT_BUDGET_INVALID",
      "The document resource budget cannot exceed the total structured resource budget.",
    );
  }
  return {
    mode,
    maximumResources,
    maximumDocumentResources,
    maximumDocumentBytes: integer({
      environment,
      key: "DISCOVERY_DOCUMENT_MAX_BYTES",
      fallback: 20_971_520,
      minimum: 65_536,
      maximum: 104_857_600,
      code: "DOCUMENT_RESPONSE_LIMIT_INVALID",
    }),
    documentParseTimeoutMs: integer({
      environment,
      key: "DISCOVERY_DOCUMENT_PARSE_TIMEOUT_MS",
      fallback: 30_000,
      minimum: 1_000,
      maximum: 120_000,
      code: "DOCUMENT_PARSE_TIMEOUT_INVALID",
    }),
    documentWorkerMaximumAttempts: integer({
      environment,
      key: "DISCOVERY_DOCUMENT_WORKER_MAX_ATTEMPTS",
      fallback: 1,
      minimum: 1,
      maximum: 2,
      code: "STRUCTURED_CONTENT_BUDGET_INVALID",
    }),
    maximumMarkdownCharactersPerResource: integer({
      environment,
      key: "DISCOVERY_MARKDOWN_MAX_CHARACTERS",
      fallback: 250_000,
      minimum: 10_000,
      maximum: 1_000_000,
      code: "STRUCTURED_MARKDOWN_LIMIT_INVALID",
    }),
    maximumSectionsPerResource: integer({
      environment,
      key: "DISCOVERY_SECTIONS_MAX_PER_RESOURCE",
      fallback: 2_000,
      minimum: 1,
      maximum: 10_000,
      code: "STRUCTURED_SECTION_LIMIT_INVALID",
    }),
    maximumTablesPerResource: integer({
      environment,
      key: "DISCOVERY_TABLES_MAX_PER_RESOURCE",
      fallback: 100,
      minimum: 1,
      maximum: 1_000,
      code: "STRUCTURED_TABLE_LIMIT_INVALID",
    }),
    maximumLinksPerResource: integer({
      environment,
      key: "DISCOVERY_LINKS_MAX_PER_RESOURCE",
      fallback: 5_000,
      minimum: 1,
      maximum: 50_000,
      code: "STRUCTURED_SECTION_LIMIT_INVALID",
    }),
    maximumFootnotesPerResource: integer({
      environment,
      key: "DISCOVERY_FOOTNOTES_MAX_PER_RESOURCE",
      fallback: 1_000,
      minimum: 1,
      maximum: 10_000,
      code: "STRUCTURED_SECTION_LIMIT_INVALID",
    }),
    maximumAssetsPerResource: integer({
      environment,
      key: "DISCOVERY_ASSETS_MAX_PER_RESOURCE",
      fallback: 1_000,
      minimum: 1,
      maximum: 10_000,
      code: "STRUCTURED_SECTION_LIMIT_INVALID",
    }),
    maximumTableRows: integer({
      environment,
      key: "DISCOVERY_TABLE_MAX_ROWS",
      fallback: 2_000,
      minimum: 1,
      maximum: 10_000,
      code: "STRUCTURED_TABLE_LIMIT_INVALID",
    }),
    maximumTableColumns: integer({
      environment,
      key: "DISCOVERY_TABLE_MAX_COLUMNS",
      fallback: 100,
      minimum: 1,
      maximum: 500,
      code: "STRUCTURED_TABLE_LIMIT_INVALID",
    }),
    maximumTableCellCharacters: integer({
      environment,
      key: "DISCOVERY_TABLE_MAX_CELL_CHARACTERS",
      fallback: 10_000,
      minimum: 1,
      maximum: 100_000,
      code: "STRUCTURED_TABLE_LIMIT_INVALID",
    }),
    maximumTableCellsPerResource: integer({
      environment,
      key: "DISCOVERY_TABLE_MAX_TOTAL_CELLS",
      fallback: 100_000,
      minimum: 1,
      maximum: 1_000_000,
      code: "STRUCTURED_TABLE_LIMIT_INVALID",
    }),
    htmlMarkdownEnabled: booleanValue(environment, "DISCOVERY_HTML_MARKDOWN_ENABLED", true),
    anydocEnabled: booleanValue(environment, "DISCOVERY_ANYDOC_ENABLED", true),
    anydocWorkerConcurrency: integer({
      environment,
      key: "DISCOVERY_ANYDOC_WORKER_CONCURRENCY",
      fallback: 1,
      minimum: 1,
      maximum: 2,
      code: "DOCUMENT_WORKER_CONCURRENCY_INVALID",
    }),
    anydocTemporaryRoot: temporaryRoot(environment, projectRoot),
    parserPolicyVersion: STRUCTURED_PARSER_POLICY_VERSION,
    anydocVersion: ANYDOC_PARSER_VERSION,
    htmlMarkdownRendererVersion: HTML_MARKDOWN_RENDERER_VERSION,
    qualityEvaluatorVersion: EXTRACTION_QUALITY_EVALUATOR_VERSION,
  };
}

export function publicStructuredContentConfigurationFingerprint(
  configuration: StructuredContentConfiguration,
): string {
  const publicConfiguration = {
    ...configuration,
    anydocTemporaryRoot: "project-owned-temporary-directory",
  };
  return createHash("sha256").update(JSON.stringify(publicConfiguration)).digest("hex");
}
