import { access, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AnyDocWorkerClient,
  DocumentTemporaryPathError,
  DocumentWorkerError,
  assertTemporaryPathInside,
  parseStructuredContentConfiguration,
} from "../../../src/extraction/index.js";

const roots: string[] = [];

function configuration(timeoutMs = 1_000) {
  const root = resolve(
    "outputs",
    `.worker-lifecycle-${String(process.pid)}-${String(roots.length)}`,
  );
  roots.push(root);
  return parseStructuredContentConfiguration(
    {
      DISCOVERY_STRUCTURED_CONTENT_MODE: "selected_resources",
      DISCOVERY_ANYDOC_TEMP_ROOT: root,
      DISCOVERY_DOCUMENT_PARSE_TIMEOUT_MS: String(timeoutMs),
    },
    "selected_resources",
    1,
    1,
  );
}

function activeRoot(): string {
  const root = roots[0];
  if (root === undefined) throw new Error("The worker test root was not initialized.");
  return root;
}

function worker(name: string, timeoutMs = 1_000): AnyDocWorkerClient {
  return new AnyDocWorkerClient(configuration(timeoutMs), {
    workerEntryPath: resolve("tests", "fixtures", "structured", "workers", name),
  });
}

async function invoke(client: AnyDocWorkerClient, signal?: AbortSignal) {
  return await client.parse({
    requestId: "request_lifecycle",
    itemId: "item_lifecycle",
    bytes: new TextEncoder().encode("bounded inert test document"),
    formatHint: "csv",
    ...(signal === undefined ? {} : { signal }),
  });
}

async function expectWorkerCode(
  client: AnyDocWorkerClient,
  code: string,
  signal?: AbortSignal,
): Promise<DocumentWorkerError> {
  try {
    await invoke(client, signal);
    throw new Error("Expected worker call to fail.");
  } catch (error) {
    expect(error).toBeInstanceOf(DocumentWorkerError);
    expect((error as DocumentWorkerError).code).toBe(code);
    return error as DocumentWorkerError;
  }
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => await rm(root, { recursive: true, force: true })),
  );
});

describe("AnyDoc worker lifecycle", () => {
  it("terminates timed-out workers and cleans parser input bytes", async () => {
    const client = worker("sleep.mjs");
    const error = await expectWorkerCode(client, "DOCUMENT_WORKER_TIMEOUT");
    expect(error.terminated).toBe(true);
    const root = activeRoot();
    const entries = await import("node:fs/promises").then(
      async ({ readdir }) => await readdir(root),
    );
    expect(entries).toEqual([]);
  });

  it("terminates cancelled workers", async () => {
    const controller = new AbortController();
    const client = worker("sleep.mjs", 10_000);
    setTimeout(() => controller.abort(), 100);
    const error = await expectWorkerCode(client, "DOCUMENT_WORKER_CANCELLED", controller.signal);
    expect(error.terminated).toBe(true);
  });

  it.each([
    ["nonzero.mjs", "DOCUMENT_WORKER_EXIT_FAILED"],
    ["missing-response.mjs", "DOCUMENT_WORKER_RESPONSE_MISSING"],
    ["malformed-response.mjs", "DOCUMENT_WORKER_RESPONSE_INVALID"],
    ["oversized-response.mjs", "DOCUMENT_WORKER_OUTPUT_TOO_LARGE"],
    ["stdout-overflow.mjs", "DOCUMENT_WORKER_OUTPUT_TOO_LARGE"],
    ["stderr-overflow.mjs", "DOCUMENT_WORKER_OUTPUT_TOO_LARGE"],
  ] as const)("maps %s to %s", async (fixture, code) => {
    await expectWorkerCode(worker(fixture, 10_000), code);
  });

  it("rejects path traversal and symbolic-link escapes", async () => {
    const root = resolve("outputs", `.worker-path-${String(process.pid)}`);
    const outside = resolve("outputs", `.worker-outside-${String(process.pid)}.bin`);
    roots.push(root);
    await mkdir(root, { recursive: true });
    await writeFile(outside, "outside", "utf8");
    try {
      await expect(assertTemporaryPathInside(root, outside)).rejects.toBeInstanceOf(
        DocumentTemporaryPathError,
      );
      const link = resolve(root, "linked-input.bin");
      try {
        await symlink(outside, link, "file");
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EPERM" || code === "EACCES") return;
        throw error;
      }
      await expect(assertTemporaryPathInside(root, link)).rejects.toBeInstanceOf(
        DocumentTemporaryPathError,
      );
    } finally {
      await rm(outside, { force: true });
    }
  });

  it("terminates the complete Windows child-process tree", async () => {
    const client = worker("process-tree.mjs");
    await expectWorkerCode(client, "DOCUMENT_WORKER_TIMEOUT");
    const marker = resolve(activeRoot(), "outputs", "c1i5-worker-child.pid");
    await access(marker);
    const childPid = Number((await readFile(marker, "utf8")).trim());
    expect(Number.isInteger(childPid)).toBe(true);
    const deadline = Date.now() + 5_000;
    let alive = true;
    while (Date.now() < deadline) {
      try {
        process.kill(childPid, 0);
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
      } catch {
        alive = false;
        break;
      }
    }
    expect(alive).toBe(false);
  });
});
