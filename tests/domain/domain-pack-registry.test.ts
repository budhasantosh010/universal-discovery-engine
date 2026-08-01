import { describe, expect, it } from "vitest";
import { DomainPackRegistry } from "../../src/domain/index.js";

describe("domain pack registry", () => {
  it("loads required packs and rejects missing packs", () => {
    const registry = new DomainPackRegistry();
    expect(registry.require("construction").label).toBe("Construction");
    expect(() => registry.require("missing-pack")).toThrow(/Missing domain pack/);
  });

  it("rejects duplicate registrations", () => {
    const registry = new DomainPackRegistry([]);
    const pack = new DomainPackRegistry().require("generic-business");
    registry.register(pack);
    expect(() => registry.register(pack)).toThrow(/Duplicate domain pack/);
  });
});
