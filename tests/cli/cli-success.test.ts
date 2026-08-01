import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../../src/cli/index.js";
import { SearchResultsArtifactV2Schema } from "../../src/contracts/index.js";

const temporaryDirectories: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("CLI success", () => {
  it("writes a validated artifact and concise summary", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-cli-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.json");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const code = await main(["examples/video-editing.json", "--output", output]);
    expect(code).toBe(0);
    const artifact = JSON.parse(await readFile(output, "utf8")) as unknown;
    expect(SearchResultsArtifactV2Schema.safeParse(artifact).success).toBe(true);
    expect(log.mock.calls.flat().join(" ")).toContain("request ID");
  });
});
