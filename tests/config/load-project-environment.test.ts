import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadProjectEnvironment } from "../../src/config/index.js";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("project environment loading", () => {
  it("loads root .env.local once while preserving explicit process values", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-env-"));
    directories.push(directory);
    await writeFile(
      join(directory, ".env.local"),
      "DISCOVERY_TAVILY_API_KEY=file-value\nDISCOVERY_BRAVE_API_KEY='quoted-value'\n",
      "utf8",
    );
    const environment: NodeJS.ProcessEnv = { DISCOVERY_TAVILY_API_KEY: "explicit-value" };
    loadProjectEnvironment({ projectRoot: directory, environment });
    expect(environment["DISCOVERY_TAVILY_API_KEY"]).toBe("explicit-value");
    expect(environment["DISCOVERY_BRAVE_API_KEY"]).toBe("quoted-value");
  });

  it("allows a missing .env.local", () => {
    const environment: NodeJS.ProcessEnv = {};
    expect(
      loadProjectEnvironment({ projectRoot: join(tmpdir(), "missing-env"), environment }),
    ).toBe(environment);
  });
});
