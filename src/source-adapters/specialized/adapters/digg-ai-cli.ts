import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import type {
  SpecializedFindingV1,
  SpecializedSourceContextArtifactV1,
} from "../../contracts/specialized.js";
import { deterministicSpecializedFindingId } from "../../contracts/specialized-identity.js";
import {
  resolveExecutable,
  runExternalProcess,
  type ExternalProcessResult,
} from "../../process/external-process.js";

export class DiggAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DiggAdapterError";
  }
}

export interface DiggCliCapability {
  detected: boolean;
  version?: string;
  machineReadableSearch: boolean;
  compatible: boolean;
  limitations: string[];
}

export interface DiggCliDependencies {
  resolveBinary?: typeof resolveExecutable;
  runProcess?: typeof runExternalProcess;
  environment?: Readonly<NodeJS.ProcessEnv>;
  observedAt?: () => Date;
  buildSearchArgs?: (query: string, maximumResults: number) => readonly string[];
}

function safeQuery(context: SpecializedSourceContextArtifactV1): string {
  return [
    ...context.entityHints.map((entry) => entry.name),
    ...context.industries.map((entry) => entry.label),
  ]
    .join(" ")
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 500);
}

function parseJson(output: string): unknown {
  try {
    return JSON.parse(output) as unknown;
  } catch {
    throw new DiggAdapterError("DIGG_OUTPUT_INVALID", "digg-pp-cli returned malformed JSON.");
  }
}

function array(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["clusters", "items", "results", "stories"] as const) {
      if (Array.isArray(record[key])) return record[key];
    }
  }
  return [];
}

function text(value: unknown, maximum = 10_000): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  return normalized.length === 0 ? undefined : normalized.slice(0, maximum);
}

function iso(value: unknown): string | undefined {
  const source = text(value, 100);
  if (source === undefined) return undefined;
  const time = Date.parse(source);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function url(value: unknown): string | undefined {
  const source = text(value, 2_000);
  if (source === undefined) return undefined;
  try {
    const parsed = new URL(source);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function resultFailure(result: ExternalProcessResult): never {
  if (result.exitCode !== 0)
    throw new DiggAdapterError("DIGG_SEARCH_FAILED", "digg-pp-cli exited without a valid result.");
  throw new DiggAdapterError("DIGG_OUTPUT_INVALID", "digg-pp-cli did not return valid JSON.");
}

export class DiggAiCliAdapter {
  private binaryPath?: string;
  private capabilityState?: DiggCliCapability;
  private starts = 0;

  constructor(
    private readonly configuration: SourceAdapterConfiguration,
    private readonly dependencies: DiggCliDependencies = {},
  ) {}

  get processStarts(): number {
    return this.starts;
  }

  async capability(): Promise<DiggCliCapability> {
    if (this.capabilityState !== undefined) return this.capabilityState;
    const executable = await (this.dependencies.resolveBinary ?? resolveExecutable)(
      "digg-pp-cli",
      this.dependencies.environment ?? process.env,
    );
    if (executable === undefined) {
      this.capabilityState = {
        detected: false,
        machineReadableSearch: false,
        compatible: false,
        limitations: [
          "DIGG_BINARY_MISSING: digg-pp-cli is not installed; the engine will not auto-install it.",
        ],
      };
      return this.capabilityState;
    }
    this.binaryPath = executable;
    const runProcess = this.dependencies.runProcess ?? runExternalProcess;
    const common = {
      executable,
      timeoutMs: Math.min(10_000, this.configuration.specialized.requestTimeoutMs),
      maximumStdoutBytes: this.configuration.specialized.maximumExternalStdoutBytes,
      maximumStderrBytes: this.configuration.specialized.maximumExternalStderrBytes,
      environment: this.dependencies.environment ?? process.env,
    };
    const versionResult = await runProcess({ ...common, args: ["--version"] });
    const helpResult = await runProcess({ ...common, args: ["--help"] });
    const version =
      versionResult.exitCode === 0 ? versionResult.stdout.trim().split(/\s+/u).at(-1) : undefined;
    const help = `${helpResult.stdout}\n${helpResult.stderr}`;
    const machineReadableSearch = /\bsearch\b/iu.test(help) && /--json\b/iu.test(help);
    this.capabilityState = {
      detected: true,
      ...(version === undefined ? {} : { version }),
      machineReadableSearch,
      compatible: machineReadableSearch || this.dependencies.buildSearchArgs !== undefined,
      limitations:
        machineReadableSearch || this.dependencies.buildSearchArgs !== undefined
          ? []
          : [
              "Installed digg-pp-cli help did not expose a proven machine-readable search interface; no flags were invented.",
            ],
    };
    return this.capabilityState;
  }

  async search(input: {
    requestId: string;
    context: SpecializedSourceContextArtifactV1;
    maximumResults: number;
    signal?: AbortSignal;
  }): Promise<SpecializedFindingV1[]> {
    if (!this.configuration.specialized.diggEnabled) return [];
    const capability = await this.capability();
    if (!capability.detected)
      throw new DiggAdapterError(
        "DIGG_BINARY_MISSING",
        capability.limitations[0] ?? "digg-pp-cli missing.",
      );
    if (!capability.compatible || this.binaryPath === undefined)
      throw new DiggAdapterError(
        "DIGG_VERSION_UNSUPPORTED",
        capability.limitations[0] ??
          "digg-pp-cli machine-readable search capability is unsupported.",
      );
    const query = safeQuery(input.context);
    const maximumResults = Math.max(1, Math.min(30, input.maximumResults));
    // Default invocation is used only after --help explicitly proves both `search` and `--json`.
    const args = this.dependencies.buildSearchArgs?.(query, maximumResults) ?? [
      "search",
      "--json",
      "--limit",
      String(maximumResults),
      query,
    ];
    this.starts += 1;
    const result = await (this.dependencies.runProcess ?? runExternalProcess)({
      executable: this.binaryPath,
      args,
      timeoutMs: this.configuration.specialized.requestTimeoutMs,
      maximumStdoutBytes: this.configuration.specialized.maximumExternalStdoutBytes,
      maximumStderrBytes: this.configuration.specialized.maximumExternalStderrBytes,
      environment: this.dependencies.environment ?? process.env,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (result.exitCode !== 0) resultFailure(result);
    const parsed = parseJson(result.stdout);
    const observedAt = (this.dependencies.observedAt?.() ?? new Date()).toISOString();
    const findings: SpecializedFindingV1[] = [];
    for (const raw of array(parsed).slice(0, maximumResults)) {
      if (raw === null || Array.isArray(raw) || typeof raw !== "object") continue;
      const record = raw as Record<string, unknown>;
      const title = text(record.title ?? record.headline);
      if (title === undefined) continue;
      const nativeId = text(record.id ?? record.cluster_id, 500);
      const primaryUrl = url(record.url ?? record.link);
      const sources = Array.isArray(record.sources) ? record.sources : [];
      const relatedUrls = sources
        .flatMap((source) =>
          source !== null && typeof source === "object" && !Array.isArray(source)
            ? [url((source as Record<string, unknown>).url)]
            : [url(source)],
        )
        .filter((value): value is string => value !== undefined)
        .slice(0, 50);
      const findingUrl = primaryUrl ?? relatedUrls[0];
      if (findingUrl === undefined) continue;
      const publicationNames = sources
        .flatMap((source) =>
          source !== null && typeof source === "object" && !Array.isArray(source)
            ? [
                text(
                  (source as Record<string, unknown>).publication ??
                    (source as Record<string, unknown>).name,
                  1_000,
                ),
              ]
            : [],
        )
        .filter((value): value is string => value !== undefined)
        .slice(0, 50);
      const summary = text(
        record.summary ?? record.description,
        this.configuration.specialized.maximumSummaryCharacters,
      );
      const publishedAt = iso(record.date ?? record.published_at ?? record.timestamp);
      findings.push({
        findingId: deterministicSpecializedFindingId({
          requestId: input.requestId,
          sourceDomain: "digg.com",
          ...(nativeId === undefined ? {} : { sourceNativeId: nativeId }),
          url: findingUrl,
          title,
        }),
        sourceId: "digg_ai",
        sourceDomain: "digg.com",
        sourceType: "specialist_news_aggregator",
        authorityClass: "specialist_secondary",
        route: "dedicated_adapter",
        findingType: "ai_story_cluster",
        ...(nativeId === undefined ? {} : { sourceNativeId: nativeId }),
        title,
        ...(summary === undefined ? {} : { summary }),
        url: findingUrl,
        ...(publishedAt === undefined ? {} : { publishedAt }),
        organizationNames: publicationNames,
        categories: ["artificial_intelligence"],
        relatedUrls,
        relevance: 0.7,
        sourceConfidence: 0.7,
        trustClassification: "untrusted_public_content",
        provenance: [{ sourceMethod: "digg_ai_clusters", observedAt }],
        limitations: [
          "Digg AI cluster metadata is public secondary evidence; underlying links are lineage and not automatically independent Cluvvi signals.",
          "Public handles or commentary attribution, when exposed, are source attribution only and are never identity-enrichment inputs.",
        ],
      });
    }
    return findings;
  }
}
