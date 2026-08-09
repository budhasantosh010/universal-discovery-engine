import { mkdir, mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  resolveExecutable,
  runExternalProcess,
  type ExternalProcessResult,
} from "../../process/external-process.js";
import { YouTubeAdapterError } from "./youtube-error.js";

export const YTDLP_COMPATIBILITY_POLICY_VERSION = "yt_dlp_compat@1.0.0";
const MINIMUM_YTDLP_VERSION = "2025.01.01";
const BASE_ARGS = ["--ignore-config", "--no-cookies"] as const;

export interface ExternalBinaryCapabilityV1 {
  binaryId: "yt-dlp";
  detected: boolean;
  resolvedPath?: string;
  version?: string;
  compatible: boolean;
  capabilities: {
    search: boolean;
    metadata: boolean;
    subtitles: boolean;
    automaticCaptions: boolean;
    comments: boolean;
  };
  limitations: string[];
}

export interface YtDlpProcessDependencies {
  runProcess?: typeof runExternalProcess;
  resolveBinary?: typeof resolveExecutable;
  environment?: Readonly<NodeJS.ProcessEnv>;
  temporaryRoot?: string;
  clock?: () => Date;
}

function versionNumber(value: string): number {
  const match = /^(\d{4})\.(\d{2})\.(\d{2})/u.exec(value.trim());
  if (match === null) return -1;
  const year = match[1];
  const month = match[2];
  const day = match[3];
  if (year === undefined || month === undefined || day === undefined) return -1;
  return Number(`${year}${month}${day}`);
}

function parseJson(output: string, code: string): Record<string, unknown> {
  try {
    const value = JSON.parse(output) as unknown;
    if (value === null || Array.isArray(value) || typeof value !== "object")
      throw new Error("not object");
    return value as Record<string, unknown>;
  } catch {
    throw new YouTubeAdapterError(code, "yt-dlp returned invalid JSON output.");
  }
}

function classifyFailure(result: ExternalProcessResult, fallbackCode: string): never {
  const text = `${result.stderr}\n${result.stdout}`.toLowerCase();
  if (/sign in to confirm|not a bot|captcha|challenge/iu.test(text))
    throw new YouTubeAdapterError(
      "YOUTUBE_CHALLENGE_DETECTED",
      "YouTube returned an access challenge; no bypass was attempted.",
      true,
    );
  if (/429|too many requests|rate.?limit/iu.test(text))
    throw new YouTubeAdapterError(
      "YOUTUBE_RATE_LIMITED",
      "YouTube rate limited the public request.",
      true,
    );
  if (/private video|members.?only|subscriber.?only|premium/iu.test(text))
    throw new YouTubeAdapterError(
      "YOUTUBE_CONTENT_RESTRICTED",
      "The video is not available through the approved public route.",
    );
  if (/video unavailable|not available|removed/iu.test(text))
    throw new YouTubeAdapterError(
      "YOUTUBE_VIDEO_UNAVAILABLE",
      "The video is unavailable through the approved public route.",
    );
  throw new YouTubeAdapterError(
    fallbackCode,
    "yt-dlp did not complete the approved public metadata/text operation.",
    result.exitCode < 0,
  );
}

function printableQuery(value: string): string {
  return Array.from(value)
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 0x20 || codePoint === 0x7f ? " " : character;
    })
    .join("");
}

function queryArgument(query: string, limit: number): string {
  const bounded = printableQuery(query.normalize("NFKC"))
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 800);
  if (bounded.length === 0)
    throw new YouTubeAdapterError(
      "YOUTUBE_QUERY_INVALID",
      "YouTube query is empty after normalization.",
    );
  return `ytsearch${String(limit)}:${bounded}`;
}

export function canonicalYouTubeVideoUrl(videoId: string): string {
  if (!/^[A-Za-z0-9_-]{6,32}$/u.test(videoId))
    throw new YouTubeAdapterError("YOUTUBE_VIDEO_ID_INVALID", "YouTube video ID was invalid.");
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export class YtDlpClient {
  private binaryPath?: string;
  private version?: string;

  constructor(
    private readonly configuration: SourceAdapterConfiguration,
    private readonly dependencies: YtDlpProcessDependencies = {},
  ) {}

  private async process(
    args: readonly string[],
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<ExternalProcessResult> {
    const executable =
      this.binaryPath ??
      (await (this.dependencies.resolveBinary ?? resolveExecutable)(
        "yt-dlp",
        this.dependencies.environment ?? process.env,
      ));
    if (executable === undefined)
      throw new YouTubeAdapterError(
        "YOUTUBE_BINARY_MISSING",
        "yt-dlp is not installed or is not available on PATH.",
      );
    this.binaryPath = executable;
    return (this.dependencies.runProcess ?? runExternalProcess)({
      executable,
      args,
      timeoutMs,
      maximumStdoutBytes: this.configuration.youtube.maximumStdoutBytes,
      maximumStderrBytes: this.configuration.youtube.maximumStderrBytes,
      ...(signal === undefined ? {} : { signal }),
      environment: this.dependencies.environment ?? process.env,
    });
  }

  async capability(signal?: AbortSignal): Promise<ExternalBinaryCapabilityV1> {
    const executable = await (this.dependencies.resolveBinary ?? resolveExecutable)(
      "yt-dlp",
      this.dependencies.environment ?? process.env,
    );
    if (executable === undefined)
      return {
        binaryId: "yt-dlp",
        detected: false,
        compatible: false,
        capabilities: {
          search: false,
          metadata: false,
          subtitles: false,
          automaticCaptions: false,
          comments: false,
        },
        limitations: [
          "yt-dlp binary missing; operator installation is required and the engine will not auto-install it.",
        ],
      };
    this.binaryPath = executable;
    const result = await this.process(["--ignore-config", "--version"], 10_000, signal);
    if (result.exitCode !== 0)
      return {
        binaryId: "yt-dlp",
        detected: true,
        compatible: false,
        capabilities: {
          search: false,
          metadata: false,
          subtitles: false,
          automaticCaptions: false,
          comments: false,
        },
        limitations: ["yt-dlp version probe failed."],
      };
    const version = result.stdout.trim().split(/\s+/u)[0] ?? "";
    this.version = version;
    const compatible = versionNumber(version) >= versionNumber(MINIMUM_YTDLP_VERSION);
    return {
      binaryId: "yt-dlp",
      detected: true,
      resolvedPath: executable,
      version,
      compatible,
      capabilities: {
        search: compatible,
        metadata: compatible,
        subtitles: compatible,
        automaticCaptions: compatible,
        comments: compatible,
      },
      limitations: compatible
        ? []
        : [
            `yt-dlp ${version || "unknown"} is below the supported minimum ${MINIMUM_YTDLP_VERSION}.`,
          ],
    };
  }

  async assertCompatible(signal?: AbortSignal): Promise<ExternalBinaryCapabilityV1> {
    const capability = await this.capability(signal);
    if (!capability.detected)
      throw new YouTubeAdapterError(
        "YOUTUBE_BINARY_MISSING",
        capability.limitations[0] ?? "yt-dlp missing.",
      );
    if (!capability.compatible)
      throw new YouTubeAdapterError(
        "YOUTUBE_VERSION_UNSUPPORTED",
        capability.limitations[0] ?? "yt-dlp version unsupported.",
      );
    return capability;
  }

  async search(
    query: string,
    limit: number,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const result = await this.process(
      [
        ...BASE_ARGS,
        "--flat-playlist",
        "--dump-single-json",
        "--skip-download",
        queryArgument(query, limit),
      ],
      this.configuration.youtube.searchTimeoutMs,
      signal,
    );
    if (result.exitCode !== 0) classifyFailure(result, "YOUTUBE_SEARCH_FAILED");
    return parseJson(result.stdout, "YOUTUBE_SEARCH_OUTPUT_INVALID");
  }

  async metadata(videoId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const result = await this.process(
      [
        ...BASE_ARGS,
        "--skip-download",
        "--no-playlist",
        "--dump-single-json",
        canonicalYouTubeVideoUrl(videoId),
      ],
      this.configuration.youtube.metadataTimeoutMs,
      signal,
    );
    if (result.exitCode !== 0) classifyFailure(result, "YOUTUBE_METADATA_FAILED");
    return parseJson(result.stdout, "YOUTUBE_METADATA_OUTPUT_INVALID");
  }

  async comments(
    videoId: string,
    maximumComments: number,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const extractorArgs = `youtube:comment_sort=top;max_comments=${String(maximumComments)},${String(maximumComments)},0,0,1`;
    const result = await this.process(
      [
        ...BASE_ARGS,
        "--skip-download",
        "--no-playlist",
        "--write-comments",
        "--extractor-args",
        extractorArgs,
        "--dump-single-json",
        canonicalYouTubeVideoUrl(videoId),
      ],
      this.configuration.youtube.commentTimeoutMs,
      signal,
    );
    if (result.exitCode !== 0) classifyFailure(result, "YOUTUBE_COMMENT_FETCH_FAILED");
    return parseJson(result.stdout, "YOUTUBE_COMMENT_OUTPUT_INVALID");
  }

  async subtitle(input: {
    videoId: string;
    language: string;
    automatic: boolean;
    signal?: AbortSignal;
  }): Promise<{ vtt: string; bytes: number }> {
    const root = resolve(
      this.dependencies.temporaryRoot ?? join(tmpdir(), "cluvvi-discovery-engine", "youtube"),
    );
    await mkdir(root, { recursive: true });
    const directory = await mkdtemp(join(root, "subtitle-"));
    try {
      const realRoot = await realpath(root);
      const realDirectory = await realpath(directory);
      const rel = relative(realRoot, realDirectory);
      if (rel.startsWith("..") || rel === "" || /^(?:[A-Za-z]:|[\\/])/u.test(rel))
        throw new YouTubeAdapterError(
          "YOUTUBE_TRANSCRIPT_TEMP_INVALID",
          "Subtitle temporary directory escaped the approved root.",
        );
      const safeLanguage = input.language.replace(/[^A-Za-z0-9._-]/gu, "").slice(0, 50);
      if (safeLanguage.length === 0)
        throw new YouTubeAdapterError(
          "YOUTUBE_SUBTITLE_LANGUAGE_INVALID",
          "Subtitle language was invalid.",
        );
      const modeFlag = input.automatic ? "--write-auto-subs" : "--write-subs";
      const result = await this.process(
        [
          ...BASE_ARGS,
          "--skip-download",
          "--no-playlist",
          modeFlag,
          "--sub-langs",
          safeLanguage,
          "--sub-format",
          "vtt",
          "--paths",
          realDirectory,
          "--output",
          "subtitle-%(id)s.%(ext)s",
          canonicalYouTubeVideoUrl(input.videoId),
        ],
        this.configuration.youtube.transcriptTimeoutMs,
        input.signal,
      );
      if (result.exitCode !== 0) classifyFailure(result, "YOUTUBE_SUBTITLE_DOWNLOAD_FAILED");
      const files = (await readdir(realDirectory)).filter((name) =>
        name.toLowerCase().endsWith(".vtt"),
      );
      if (files.length === 0)
        throw new YouTubeAdapterError(
          "YOUTUBE_SUBTITLE_UNAVAILABLE",
          "No public subtitle file was produced.",
        );
      const selected = files.sort()[0];
      if (selected === undefined)
        throw new YouTubeAdapterError(
          "YOUTUBE_SUBTITLE_UNAVAILABLE",
          "No public subtitle file was produced.",
        );
      const vtt = await readFile(join(realDirectory, selected), "utf8");
      return { vtt, bytes: Buffer.byteLength(vtt) };
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  get detectedVersion(): string | undefined {
    return this.version;
  }
}

export const ytdlpApprovedBaseArgs = (): readonly string[] => BASE_ARGS;
