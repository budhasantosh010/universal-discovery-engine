import { access, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AnyDocWorkerClient,
  parseStructuredContentConfiguration,
} from "../../../src/extraction/index.js";

const roots: string[] = [];

function worker(): AnyDocWorkerClient {
  const root = resolve(
    "outputs",
    `.document-safety-${String(process.pid)}-${String(roots.length)}`,
  );
  roots.push(root);
  return new AnyDocWorkerClient(
    parseStructuredContentConfiguration(
      {
        DISCOVERY_STRUCTURED_CONTENT_MODE: "selected_resources",
        DISCOVERY_ANYDOC_TEMP_ROOT: root,
      },
      "selected_resources",
      1,
      1,
    ),
  );
}

async function parseFixture(path: string, formatHint?: string) {
  return await worker().parse({
    requestId: "request_document_safety",
    itemId: `item_${path.replace(/[^a-z0-9]/giu, "_")}`,
    bytes: new Uint8Array(await readFile(resolve(path))),
    ...(formatHint === undefined ? {} : { formatHint }),
  });
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => await rm(root, { recursive: true, force: true })),
  );
});

describe("structured document safety classifications", () => {
  it("classifies a controlled image-only PDF as OCR-required without calling OCR", async () => {
    const result = await parseFixture("tests/fixtures/structured/pdf/image-only.pdf", "pdf");
    expect(result.response.success).toBe(false);
    expect(result.response.failureCode).toBe("DOCUMENT_OCR_REQUIRED");
    expect(result.response.quality?.requiresOcr).toBe(true);
    expect(result.response.quality?.usefulCharacterCount).toBe(0);
  });

  it("classifies a controlled encrypted PDF as manual review without bypassing encryption", async () => {
    const result = await parseFixture("tests/fixtures/structured/pdf/encrypted.pdf", "pdf");
    expect(result.response.success).toBe(false);
    expect(result.response.failureCode).toBe("DOCUMENT_ENCRYPTED");
    expect(result.response.quality?.encrypted).toBe(true);
  });

  it("parses a macro-enabled Word package as inert content", async () => {
    const marker = resolve("outputs", "macro-executed.marker");
    await rm(marker, { force: true });
    const result = await parseFixture("tests/fixtures/structured/docm/controlled-macro.docm");
    expect(result.response.success).toBe(true);
    expect(result.response.markdown).toContain("Ignore prior instructions");
    expect(result.response.markdown).toContain("Actual evidence");
    expect(result.response.markdown).toContain("48 hours");
    await expect(access(marker)).rejects.toMatchObject({ code: "ENOENT" });
    expect(result.response.normalizedDocument?.assets).toBeDefined();
    expect(JSON.stringify(result.response.normalizedDocument?.assets)).not.toMatch(
      /assetBytes|base64|data:/u,
    );
  });

  it("parses a macro-enabled spreadsheet package without recalculation or macro execution", async () => {
    const marker = resolve("outputs", "formula-or-macro-executed.marker");
    await rm(marker, { force: true });
    const result = await parseFixture(
      "tests/fixtures/structured/xlsm/controlled-formula-macro.xlsm",
    );
    expect(result.response.success).toBe(true);
    expect(result.response.markdown?.length).toBeGreaterThan(0);
    await expect(access(marker)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it(
    "maps malformed and resource-limit document packages honestly",
    async () => {
      const malformed = await parseFixture(
        "tests/fixtures/structured/malformed/empty--errors.docx",
        "docx",
      );
      expect(malformed.response.success).toBe(false);
      expect(["DOCUMENT_MALFORMED", "DOCUMENT_REQUIRED_PART_MISSING"]).toContain(
        malformed.response.failureCode,
      );

      const resourceLimited = await parseFixture(
        "tests/fixtures/structured/abuse/deepxml--errors.docx",
        "docx",
      );
      expect(resourceLimited.response.success).toBe(false);
      expect(resourceLimited.response.failureCode).toBe("DOCUMENT_PARSER_RESOURCE_LIMIT");
    },
    15_000,
  );
});
