import { spawn, type ChildProcessByStdio } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, extname, isAbsolute, join } from "node:path";
import type { Readable } from "node:stream";

type ExternalChild = ChildProcessByStdio<null, Readable, Readable>;

export class ExternalProcessError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exitCode?: number,
    readonly terminated = false,
  ) {
    super(message);
    this.name = "ExternalProcessError";
  }
}

export interface ExternalProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  stdoutBytes: number;
  stderrBytes: number;
  terminated: boolean;
}

export interface ExternalProcessOptions {
  executable: string;
  args: readonly string[];
  timeoutMs: number;
  maximumStdoutBytes: number;
  maximumStderrBytes: number;
  cwd?: string;
  signal?: AbortSignal;
  environment?: Readonly<NodeJS.ProcessEnv>;
  spawnProcess?: typeof spawn;
}

export function safeExternalProcessEnvironment(
  source: Readonly<NodeJS.ProcessEnv> = process.env,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const key of [
    "PATH",
    "Path",
    "PATHEXT",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "TMPDIR",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "LANG",
    "LC_ALL",
  ] as const) {
    const value = source[key];
    if (value !== undefined) environment[key] = value;
  }
  environment.NO_COLOR = "1";
  environment.PYTHONUNBUFFERED = "1";
  return environment;
}

export async function terminateExternalProcessTree(child: ExternalChild): Promise<void> {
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

function waitForExit(child: ExternalChild): Promise<number> {
  return new Promise((resolveExit, rejectExit) => {
    child.once("error", () =>
      rejectExit(
        new ExternalProcessError(
          "EXTERNAL_PROCESS_START_FAILED",
          "The configured external process could not start.",
        ),
      ),
    );
    child.once("exit", (code) => resolveExit(code ?? -1));
  });
}

function boundedCollector(
  stream: Readable,
  maximumBytes: number,
  label: "stdout" | "stderr",
): { chunks: Buffer[]; bytes: () => number; overflow: Promise<never> } {
  const chunks: Buffer[] = [];
  let total = 0;
  let overflowed = false;
  let rejectOverflow: (error: Error) => void = () => undefined;
  const overflow = new Promise<never>((_resolve, reject) => {
    rejectOverflow = reject;
  });
  stream.on("data", (chunk: Buffer | string) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total <= maximumBytes) chunks.push(buffer);
    if (!overflowed && total > maximumBytes) {
      overflowed = true;
      rejectOverflow(
        new ExternalProcessError(
          `EXTERNAL_PROCESS_${label.toUpperCase()}_TOO_LARGE`,
          `The external process ${label} exceeded its configured safety limit.`,
          undefined,
          true,
        ),
      );
    }
  });
  return { chunks, bytes: () => total, overflow };
}

export async function runExternalProcess(
  options: ExternalProcessOptions,
): Promise<ExternalProcessResult> {
  if (options.args.some((argument) => argument.includes("\u0000"))) {
    throw new ExternalProcessError(
      "EXTERNAL_PROCESS_ARGUMENT_INVALID",
      "External process arguments may not contain NUL characters.",
    );
  }
  const spawnProcess = options.spawnProcess ?? spawn;
  const child = spawnProcess(options.executable, [...options.args], {
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    env: safeExternalProcessEnvironment(options.environment),
    shell: false,
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  }) as ExternalChild;
  const stdout = boundedCollector(child.stdout, options.maximumStdoutBytes, "stdout");
  const stderr = boundedCollector(child.stderr, options.maximumStderrBytes, "stderr");
  let timeout: NodeJS.Timeout | undefined;
  let abortListener: (() => void) | undefined;
  let terminated = false;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () =>
        reject(
          new ExternalProcessError(
            "EXTERNAL_PROCESS_TIMEOUT",
            "The external process exceeded its configured timeout.",
            undefined,
            true,
          ),
        ),
      options.timeoutMs,
    );
  });
  const abortPromise = new Promise<never>((_resolve, reject) => {
    abortListener = () =>
      reject(
        new ExternalProcessError(
          "EXTERNAL_PROCESS_CANCELLED",
          "The external process was cancelled.",
          undefined,
          true,
        ),
      );
    if (options.signal?.aborted === true) abortListener();
    else options.signal?.addEventListener("abort", abortListener, { once: true });
  });
  try {
    let exitCode: number;
    try {
      exitCode = await Promise.race([
        waitForExit(child),
        timeoutPromise,
        abortPromise,
        stdout.overflow,
        stderr.overflow,
      ]);
    } catch (error) {
      terminated = true;
      await terminateExternalProcessTree(child);
      throw error;
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      if (abortListener !== undefined) options.signal?.removeEventListener("abort", abortListener);
    }
    return {
      exitCode,
      stdout: Buffer.concat(stdout.chunks).toString("utf8"),
      stderr: Buffer.concat(stderr.chunks).toString("utf8"),
      stdoutBytes: stdout.bytes(),
      stderrBytes: stderr.bytes(),
      terminated,
    };
  } finally {
    if (child.exitCode === null) {
      terminated = true;
      await terminateExternalProcessTree(child).catch(() => undefined);
    }
  }
}

async function executableFile(path: string): Promise<boolean> {
  try {
    await access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveExecutable(
  binaryName: string,
  environment: Readonly<NodeJS.ProcessEnv> = process.env,
): Promise<string | undefined> {
  if (binaryName.includes("\u0000") || binaryName.trim().length === 0) return undefined;
  if (isAbsolute(binaryName)) return (await executableFile(binaryName)) ? binaryName : undefined;
  const pathValue = environment.PATH ?? environment.Path ?? "";
  const extensions =
    process.platform === "win32"
      ? (environment.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .filter(Boolean)
          .map((value) => value.toLowerCase())
      : [""];
  const hasExtension = extname(binaryName).length > 0;
  for (const directory of pathValue.split(delimiter).filter(Boolean)) {
    const candidates =
      process.platform === "win32" && !hasExtension
        ? extensions.map((extension) => join(directory, `${binaryName}${extension}`))
        : [join(directory, binaryName)];
    for (const candidate of candidates) if (await executableFile(candidate)) return candidate;
  }
  return undefined;
}
