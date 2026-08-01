import { access, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../../src/cli/index.js";
import { writeArtifactAtomically } from "../../src/cli/write-artifact.js";
import { runDiscovery } from "../../src/runner/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

const temporaryDirectories: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("CLI failure handling", () => {
  it("returns nonzero for missing and invalid JSON input", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await main(["missing-file.json"])).not.toBe(0);

    const directory = await mkdtemp(join(tmpdir(), "discovery-invalid-"));
    temporaryDirectories.push(directory);
    const invalid = join(directory, "invalid.json");
    await writeFile(invalid, "{ invalid", "utf8");
    expect(await main([invalid])).not.toBe(0);
  });

  it("does not leave a partial temporary artifact when output is unwritable", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-output-"));
    temporaryDirectories.push(directory);
    const targetDirectory = join(directory, "artifact.json");
    await mkdir(targetDirectory);
    const { artifact } = await runDiscovery(baseRequest(), createTestContext());
    await expect(writeArtifactAtomically(targetDirectory, artifact)).rejects.toThrow();
    await expect(access(`${targetDirectory}.tmp`)).rejects.toThrow();
  });
});
