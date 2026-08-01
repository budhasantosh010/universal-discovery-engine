import { describe, expect, it } from "vitest";
import { DomainPackRegistry, mergeDomainPacks } from "../../src/domain/index.js";

const cases = [
  ["agriculture", "technology-function"],
  ["real-estate", "new-jersey-geography"],
  ["government-procurement", "document-automation-function"],
  ["bio-science", "operations-function"],
] as const;

describe("cross-domain composition", () => {
  it.each(cases)("merges %s + %s without runner-specific code", (left, right) => {
    const registry = new DomainPackRegistry();
    const context = mergeDomainPacks([registry.require(left), registry.require(right)]);
    expect(context.packIds).toEqual([left, right]);
    expect(context.queryTemplates.length).toBeGreaterThan(4);
  });
});
