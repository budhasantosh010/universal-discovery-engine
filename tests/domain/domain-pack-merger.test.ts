import { describe, expect, it } from "vitest";
import { DomainPackRegistry, mergeDomainPacks, type DomainPackV1 } from "../../src/domain/index.js";

describe("domain pack merger", () => {
  it("preserves order and deduplicates values", () => {
    const registry = new DomainPackRegistry();
    const context = mergeDomainPacks([
      registry.require("agriculture"),
      registry.require("technology-function"),
    ]);
    expect(context.packIds).toEqual(["agriculture", "technology-function"]);
    expect(new Set(context.vocabulary).size).toBe(context.vocabulary.length);
    expect(context.queryTemplates.some((template) => template.id === "technology-automation")).toBe(
      true,
    );
    expect(context.preferredSourceZones).toContain("business_directories");
    expect(context.preferredSourceZones).toContain("industry_publications");
  });

  it("reports conflicting template IDs without silent overwrite", () => {
    const registry = new DomainPackRegistry();
    const first = registry.require("generic-business");
    const firstTemplate = first.queryTemplates[0];
    if (!firstTemplate) throw new Error("Expected generic query template");
    const conflicting: DomainPackV1 = {
      ...first,
      id: "conflict-pack",
      queryTemplates: [{ ...firstTemplate, template: "different template" }],
    };
    const context = mergeDomainPacks([first, conflicting]);
    expect(context.warnings).toContain(
      "Conflicting query template preserved from first pack: generic-direct",
    );
  });
});
