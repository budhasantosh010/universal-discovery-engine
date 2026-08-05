import { readFile, readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AnyDocWorkerClient,
  parseStructuredContentConfiguration,
  safeAnyDocWorkerEnvironment,
} from "../../../src/extraction/index.js";

const temporaryRoots: string[] = [];

function client(): AnyDocWorkerClient {
  const root = resolve(
    "outputs",
    `.anydoc-test-${String(process.pid)}-${String(temporaryRoots.length)}`,
  );
  temporaryRoots.push(root);
  return new AnyDocWorkerClient(
    parseStructuredContentConfiguration(
      {
        DISCOVERY_STRUCTURED_CONTENT_MODE: "selected_resources",
        DISCOVERY_ANYDOC_TEMP_ROOT: root,
      },
      "selected_resources",
      8,
      4,
    ),
  );
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map(async (root) => await rm(root, { recursive: true, force: true })),
  );
});

const cases = [
  ["pdf", "tests/fixtures/structured/pdf/text.pdf"],
  ["doc", "tests/fixtures/structured/doc/text.doc"],
  ["docx", "tests/fixtures/structured/docx/handmade-rich.docx"],
  ["ppt", "tests/fixtures/structured/ppt/pres.ppt"],
  ["pptx", "tests/fixtures/structured/pptx/handmade-order.pptx"],
  ["xls", "tests/fixtures/structured/xls/sheet.xls"],
  ["xlsx", "tests/fixtures/structured/xlsx/handmade-merged.xlsx"],
  ["odt", "tests/fixtures/structured/odt/text.odt"],
  ["ods", "tests/fixtures/structured/ods/sheet.ods"],
  ["odp", "tests/fixtures/structured/odp/pres.odp"],
  ["rtf", "tests/fixtures/structured/rtf/text.rtf"],
  ["epub", "tests/fixtures/structured/epub/handmade-features.epub"],
  ["csv", "tests/fixtures/structured/csv/handmade-quoted.csv"],
] as const;

describe("isolated AnyDoc worker", () => {
  it.each(cases)(
    "converts %s through the real Windows worker",
    async (format, path) => {
      const worker = client();
      const result = await worker.parse({
        requestId: "request_worker_formats",
        itemId: `item_${format}`,
        bytes: new Uint8Array(await readFile(resolve(path))),
        formatHint: format,
        originalFileNameHint: `fixture.${format}`,
      });
      expect(result.exitCode).toBe(0);
      expect(result.response.success).toBe(true);
      expect(result.response.markdown?.length).toBeGreaterThan(0);
      expect(result.response.quality?.usefulCharacterCount).toBeGreaterThan(0);
      expect(result.response.normalizedDocument?.sections.length).toBeGreaterThan(0);
      for (const root of temporaryRoots) {
        const entries = await readdir(root).catch(() => [] as string[]);
        expect(entries).toEqual([]);
      }
    },
    30_000,
  );

  it("maps an encrypted document to a safe manual-required parser result", async () => {
    const worker = client();
    const result = await worker.parse({
      requestId: "request_worker_encrypted",
      itemId: "item_encrypted",
      bytes: new Uint8Array(
        await readFile(resolve("tests/fixtures/structured/malformed/encrypted--errors.odt")),
      ),
      formatHint: "odt",
    });
    expect(result.response.success).toBe(false);
    expect(result.response.failureCode).toBe("DOCUMENT_ENCRYPTED");
    expect(result.response.quality?.encrypted).toBe(true);
  });

  it("allowlists the worker environment and excludes secrets", () => {
    const environment = safeAnyDocWorkerEnvironment({
      PATH: "safe-path",
      SystemRoot: "safe-root",
      TEMP: "safe-temp",
      DISCOVERY_TAVILY_API_KEY: "do-not-forward",
      DISCOVERY_BRAVE_API_KEY: "do-not-forward",
      AUTHORIZATION: "do-not-forward",
    });
    expect(environment.PATH).toBe("safe-path");
    expect(environment.SystemRoot).toBe("safe-root");
    expect(environment.TEMP).toBe("safe-temp");
    expect(environment).not.toHaveProperty("DISCOVERY_TAVILY_API_KEY");
    expect(environment).not.toHaveProperty("DISCOVERY_BRAVE_API_KEY");
    expect(environment).not.toHaveProperty("AUTHORIZATION");
  });
});
