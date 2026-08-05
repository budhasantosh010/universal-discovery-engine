import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

export interface DocumentTemporaryFiles {
  directory: string;
  inputFilePath: string;
  requestFilePath: string;
  responseFilePath: string;
}

export class DocumentTemporaryPathError extends Error {
  readonly code = "DOCUMENT_WORKER_TEMP_PATH_INVALID";
  constructor(message: string) {
    super(message);
    this.name = "DocumentTemporaryPathError";
  }
}

function inside(parent: string, child: string): boolean {
  const relation = relative(parent, child);
  return relation === "" || (!relation.startsWith("..") && !isAbsolute(relation));
}

export async function assertTemporaryPathInside(root: string, target: string): Promise<string> {
  const rootResolved = resolve(root);
  const targetResolved = resolve(target);
  if (!inside(rootResolved, targetResolved)) {
    throw new DocumentTemporaryPathError("The parser temporary path escaped its approved root.");
  }
  const rootReal = await realpath(rootResolved);
  const targetStats = await lstat(targetResolved);
  if (targetStats.isSymbolicLink()) {
    throw new DocumentTemporaryPathError(
      "Symbolic links are not allowed in parser temporary paths.",
    );
  }
  const targetReal = await realpath(targetResolved);
  if (!inside(rootReal, targetReal)) {
    throw new DocumentTemporaryPathError(
      "The parser temporary path resolved outside its approved root.",
    );
  }
  return targetReal;
}

export async function createDocumentTemporaryFiles(input: {
  temporaryRoot: string;
  bytes: Uint8Array;
  extension?: string;
}): Promise<DocumentTemporaryFiles> {
  const root = resolve(input.temporaryRoot);
  await mkdir(root, { recursive: true });
  const rootStats = await lstat(root);
  if (rootStats.isSymbolicLink()) {
    throw new DocumentTemporaryPathError("The parser temporary root cannot be a symbolic link.");
  }
  const directory = await mkdtemp(join(root, "parse-"));
  const extension = input.extension?.replace(/[^a-z0-9]/giu, "").slice(0, 16);
  const inputFilePath = join(directory, `input${extension ? `.${extension}` : ".bin"}`);
  const requestFilePath = join(directory, "request.v1.json");
  const responseFilePath = join(directory, "response.v1.json");
  await writeFile(inputFilePath, input.bytes, { flag: "wx" });
  await assertTemporaryPathInside(root, directory);
  await assertTemporaryPathInside(root, inputFilePath);
  return { directory, inputFilePath, requestFilePath, responseFilePath };
}

export async function cleanupDocumentTemporaryFiles(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true });
}
