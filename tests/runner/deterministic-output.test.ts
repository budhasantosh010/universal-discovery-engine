import { describe, expect, it } from "vitest";
import { runDiscovery } from "../../src/runner/index.js";
import { baseRequest, createTestContext } from "../helpers.js";

describe("deterministic output", () => {
  it("produces identical artifacts for identical fixture input, clock, and registry", async () => {
    const first = await runDiscovery(baseRequest(), createTestContext());
    const second = await runDiscovery(baseRequest(), createTestContext());
    expect(first.artifact).toEqual(second.artifact);
  });
});
