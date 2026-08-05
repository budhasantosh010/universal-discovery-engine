import { spawn, type ChildProcessByStdio } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { StructuredContentConfiguration } from "../config/index.js";
import {
  AnyDocWorkerRequestV1Schema,
  AnyDocWorkerResponseV1Schema,
  type AnyDocWorkerResponseV1,
} from "./anydoc-worker-protocol.js";
import {
  cleanupDocumentTemporaryFiles,
  createDocumentTemporaryFiles,
} from "./document-temp-file.js";

type WorkerChild = ChildProcessByStdio<null, Readable, Readable>;

const MAXIMUM_STDOUT_BYTES = 2_097_152;
const MAXIMUM_STDERR_BYTES = 2_097_152;
const MAXIMUM_RESPONSE_BYTES = 4_194_304;

export class DocumentWorkerError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exitCode?: number,
    readonly terminated = false,
  ) {
    super(message);
    this.name = "DocumentWorkerError";
  }
}

export interface AnyDocWorkerClientResult {
  response: AnyDocWorkerResponseV1;
  exitCode: number;
  terminated: boolean;
  stdoutBytes: number;
  stderrBytes: number;
}

export interface AnyDocWorkerClientOptions {
  workerEntryPath?: string;
  spawnProcess?: typeof spawn;
}

function workerInvocation(entryOverride?: string): { command: string; args: string[] } {
  if (entryOverride !== undefined) return { command: process.execPath, args: [entryOverride] };
  const javascriptEntry = fileURLToPath(new URL("./anydoc-worker-entry.js", import.meta.url));
  if (existsSync(javascriptEntry)) return { command: process.execPath, args: [javascriptEntry] };
  return {
    command: process.execPath,
    args: ["--import", "tsx", javascriptEntry.replace(/\.js$/u, ".ts")],
  };
}

export function safeAnyDocWorkerEnvironment(
  source: Readonly<NodeJS.ProcessEnv> = process.env,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP"] as const) {
    const value = source[key];
    if (value !== undefined) environment[key] = value;
  }
  environment.NODE_ENV = "production";
  environment.NO_COLOR = "1";
  return environment;
}

export async function terminateAnyDocWorkerTree(child: WorkerChild): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") {
    await new Promise<void>((resolveTermination) => {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
        shell: false,
        windowsHide: true,
        stdio: "ignore",
      });
      killer.once("error", () => resolveTermination());
      killer.once("exit", () => resolveTermination());
    });
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function boundedOutput(
  stream: Readable,
  maximumBytes: number,
  label: "stdout" | "stderr",
): { bytes: () => number; overflow: Promise<never> } {
  let total = 0;
  let overflowed = false;
  let rejectOverflow: (error: Error) => void = () => undefined;
  const overflow = new Promise<never>((_resolve, reject) => {
    rejectOverflow = reject;
  });
  stream.on("data", (chunk: Buffer | string) => {
    total += Buffer.byteLength(chunk);
    if (!overflowed && total > maximumBytes) {
      overflowed = true;
      rejectOverflow(
        new DocumentWorkerError(
          "DOCUMENT_WORKER_OUTPUT_TOO_LARGE",
          `The parser ${label} exceeded its fixed safety limit.`,
          undefined,
          true,
        ),
      );
    }
  });
  return { bytes: () => total, overflow };
}

function waitForExit(child: WorkerChild): Promise<number> {
  return new Promise((resolveExit, rejectExit) => {
    child.once("error", () =>
      rejectExit(
        new DocumentWorkerError(
          "DOCUMENT_WORKER_START_FAILED",
          "The local document parser worker could not start.",
        ),
      ),
    );
    child.once("exit", (code) => resolveExit(code ?? -1));
  });
}

export class AnyDocWorkerClient {
  constructor(
    private readonly configuration: StructuredContentConfiguration,
    private readonly options: AnyDocWorkerClientOptions = {},
  ) {}

  async parse(input: {
    requestId: string;
    itemId: string;
    bytes: Uint8Array;
    formatHint?: string;
    originalFileNameHint?: string;
    signal?: AbortSignal;
  }): Promise<AnyDocWorkerClientResult> {
    const files = await createDocumentTemporaryFiles({
      temporaryRoot: this.configuration.anydocTemporaryRoot,
      bytes: input.bytes,
      ...(input.formatHint === undefined ? {} : { extension: input.formatHint }),
    });
    let child: WorkerChild | undefined;
    let terminated = false;
    try {
      const request = AnyDocWorkerRequestV1Schema.parse({
        schemaVersion: "1.0",
        requestId: input.requestId,
        itemId: input.itemId,
        inputFilePath: files.inputFilePath,
        ...(input.formatHint === undefined ? {} : { formatHint: input.formatHint }),
        ...(input.originalFileNameHint === undefined
          ? {}
          : { originalFileNameHint: input.originalFileNameHint }),
        maximumMarkdownCharacters: this.configuration.maximumMarkdownCharactersPerResource,
        maximumSections: this.configuration.maximumSectionsPerResource,
        maximumTables: this.configuration.maximumTablesPerResource,
        maximumLinks: this.configuration.maximumLinksPerResource,
        maximumFootnotes: this.configuration.maximumFootnotesPerResource,
        maximumAssets: this.configuration.maximumAssetsPerResource,
        maximumTableRows: this.configuration.maximumTableRows,
        maximumTableColumns: this.configuration.maximumTableColumns,
        maximumTableCellCharacters: this.configuration.maximumTableCellCharacters,
        maximumTableCells: this.configuration.maximumTableCellsPerResource,
      });
      await writeFile(files.requestFilePath, `${JSON.stringify(request)}\n`, { flag: "wx" });
      const invocation = workerInvocation(this.options.workerEntryPath);
      const spawnProcess = this.options.spawnProcess ?? spawn;
      const launched = spawnProcess(
        invocation.command,
        [
          ...invocation.args,
          "--request-file",
          files.requestFilePath,
          "--response-file",
          files.responseFilePath,
        ],
        {
          cwd: dirname(files.directory),
          env: safeAnyDocWorkerEnvironment(),
          shell: false,
          windowsHide: true,
          detached: process.platform !== "win32",
          stdio: ["ignore", "pipe", "pipe"],
        },
      ) as WorkerChild;
      child = launched;
      const stdout = boundedOutput(launched.stdout, MAXIMUM_STDOUT_BYTES, "stdout");
      const stderr = boundedOutput(launched.stderr, MAXIMUM_STDERR_BYTES, "stderr");
      let timeout: NodeJS.Timeout | undefined;
      let abortListener: (() => void) | undefined;
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              new DocumentWorkerError(
                "DOCUMENT_WORKER_TIMEOUT",
                "The local document parser exceeded its configured timeout.",
                undefined,
                true,
              ),
            ),
          this.configuration.documentParseTimeoutMs,
        );
      });
      const abortPromise = new Promise<never>((_resolve, reject) => {
        abortListener = () =>
          reject(
            new DocumentWorkerError(
              "DOCUMENT_WORKER_CANCELLED",
              "The local document parser was cancelled.",
              undefined,
              true,
            ),
          );
        if (input.signal?.aborted === true) abortListener();
        else input.signal?.addEventListener("abort", abortListener, { once: true });
      });
      let exitCode: number;
      try {
        exitCode = await Promise.race([
          waitForExit(launched),
          timeoutPromise,
          abortPromise,
          stdout.overflow,
          stderr.overflow,
        ]);
      } catch (error) {
        terminated = true;
        await terminateAnyDocWorkerTree(launched);
        throw error;
      } finally {
        if (timeout !== undefined) clearTimeout(timeout);
        if (abortListener !== undefined) input.signal?.removeEventListener("abort", abortListener);
      }
      if (exitCode !== 0) {
        throw new DocumentWorkerError(
          "DOCUMENT_WORKER_EXIT_FAILED",
          "The local document parser exited without a valid result.",
          exitCode,
        );
      }
      let responseStats;
      try {
        responseStats = await stat(files.responseFilePath);
      } catch {
        throw new DocumentWorkerError(
          "DOCUMENT_WORKER_RESPONSE_MISSING",
          "The local document parser did not produce its response sidecar.",
          exitCode,
        );
      }
      if (responseStats.size > MAXIMUM_RESPONSE_BYTES) {
        throw new DocumentWorkerError(
          "DOCUMENT_WORKER_OUTPUT_TOO_LARGE",
          "The local document parser response exceeded its fixed safety limit.",
          exitCode,
        );
      }
      let response: AnyDocWorkerResponseV1;
      try {
        response = AnyDocWorkerResponseV1Schema.parse(
          JSON.parse(await readFile(files.responseFilePath, "utf8")) as unknown,
        );
      } catch {
        throw new DocumentWorkerError(
          "DOCUMENT_WORKER_RESPONSE_INVALID",
          "The local document parser returned an invalid response sidecar.",
          exitCode,
        );
      }
      if (response.requestId !== input.requestId || response.itemId !== input.itemId) {
        throw new DocumentWorkerError(
          "DOCUMENT_WORKER_RESPONSE_INVALID",
          "The local document parser response identity did not match its request.",
          exitCode,
        );
      }
      return {
        response,
        exitCode,
        terminated,
        stdoutBytes: stdout.bytes(),
        stderrBytes: stderr.bytes(),
      };
    } finally {
      if (child !== undefined && child.exitCode === null) {
        terminated = true;
        await terminateAnyDocWorkerTree(child).catch(() => undefined);
      }
      await cleanupDocumentTemporaryFiles(files.directory).catch(() => undefined);
    }
  }
}
