import { formatFromBytes, formatFromExtension } from "@firecrawl/anydoc";
import { open, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mapAnyDocError } from "./anydoc-error-mapper.js";
import {
  AnyDocWorkerRequestV1Schema,
  AnyDocWorkerResponseV1Schema,
  type AnyDocWorkerResponseV1,
} from "./anydoc-worker-protocol.js";
import { convertAnyDocBytes } from "./document-result-normalizer.js";
import { assertTemporaryPathInside } from "./document-temp-file.js";

const MAXIMUM_REQUEST_BYTES = 1_048_576;
const MAXIMUM_INPUT_BYTES = 104_857_600;
const MAXIMUM_RESPONSE_BYTES = 4_194_304;

function argumentValue(args: string[], name: string): string {
  if (!args.includes(name)) throw new Error(`Missing required ${name} argument.`);
  const index = args.indexOf(name);
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`Missing required ${name} argument.`);
  }
  return value;
}

function inside(parent: string, child: string): boolean {
  const relation = relative(parent, child);
  return relation === "" || (!relation.startsWith("..") && !isAbsolute(relation));
}

async function writeResponse(path: string, response: AnyDocWorkerResponseV1): Promise<void> {
  let serialized = `${JSON.stringify(AnyDocWorkerResponseV1Schema.parse(response))}\n`;
  if (Buffer.byteLength(serialized, "utf8") > MAXIMUM_RESPONSE_BYTES) {
    serialized = `${JSON.stringify(
      AnyDocWorkerResponseV1Schema.parse({
        schemaVersion: "1.0",
        requestId: response.requestId,
        itemId: response.itemId,
        success: false,
        failureCode: "DOCUMENT_WORKER_OUTPUT_TOO_LARGE",
        safeFailureMessage: "The parser response exceeded its fixed safety limit.",
      }),
    )}\n`;
  }
  const temporary = `${path}.tmp`;
  const handle = await open(temporary, "wx");
  try {
    await handle.writeFile(serialized, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function runAnyDocWorker(args = process.argv.slice(2)): Promise<void> {
  const requestFilePath = resolve(argumentValue(args, "--request-file"));
  const responseFilePath = resolve(argumentValue(args, "--response-file"));
  const temporaryDirectory = dirname(requestFilePath);
  if (
    dirname(responseFilePath) !== temporaryDirectory ||
    !inside(temporaryDirectory, responseFilePath)
  ) {
    throw new Error(
      "Worker request and response files must share one isolated temporary directory.",
    );
  }
  await assertTemporaryPathInside(temporaryDirectory, requestFilePath);
  const requestStats = await stat(requestFilePath);
  if (requestStats.size > MAXIMUM_REQUEST_BYTES)
    throw new Error("Worker request sidecar is too large.");
  const request = AnyDocWorkerRequestV1Schema.parse(
    JSON.parse(await readFile(requestFilePath, "utf8")) as unknown,
  );
  const inputFilePath = await assertTemporaryPathInside(temporaryDirectory, request.inputFilePath);
  const inputStats = await stat(inputFilePath);
  if (inputStats.size > MAXIMUM_INPUT_BYTES)
    throw new Error("Worker input exceeds its hard limit.");
  const bytes = new Uint8Array(await readFile(inputFilePath));
  const detected =
    formatFromBytes(bytes) ??
    (request.formatHint === undefined ? null : formatFromExtension(request.formatHint));
  let response: AnyDocWorkerResponseV1;
  try {
    response = await convertAnyDocBytes({ request, bytes });
  } catch (error) {
    const mapped = mapAnyDocError(error, detected ?? request.formatHint);
    response = {
      schemaVersion: "1.0",
      requestId: request.requestId,
      itemId: request.itemId,
      success: false,
      ...(detected === null ? {} : { detectedFormat: detected }),
      failureCode: mapped.failureCode,
      safeFailureMessage: mapped.safeFailureMessage,
      quality: {
        usefulCharacterCount: 0,
        headingCount: 0,
        paragraphCount: 0,
        listCount: 0,
        tableCount: 0,
        blockquoteCount: 0,
        codeBlockCount: 0,
        footnoteCount: 0,
        linkCount: 0,
        assetCount: 0,
        structurePreservationScore: 0,
        textQualityScore: 0,
        boilerplateScore: 0,
        completenessScore: 0,
        completeness: "none",
        requiresJavaScript: false,
        requiresOcr: mapped.requiresOcr,
        encrypted: mapped.encrypted,
        malformed: mapped.malformed,
        truncated: false,
        limitations: [mapped.safeFailureMessage],
      },
    };
  } finally {
    bytes.fill(0);
  }
  await writeResponse(responseFilePath, response);
}

const isEntry =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  runAnyDocWorker().catch(() => {
    process.exitCode = 1;
  });
}
