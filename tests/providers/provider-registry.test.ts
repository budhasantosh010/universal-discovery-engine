import { describe, expect, it } from "vitest";
import { FixtureProvider, ProviderRegistry } from "../../src/providers/index.js";

describe("provider registry", () => {
  it("registers and retrieves providers", () => {
    const provider = new FixtureProvider();
    const registry = new ProviderRegistry([provider]);
    expect(registry.get(provider.id)).toBe(provider);
  });

  it("rejects duplicate provider IDs", () => {
    const provider = new FixtureProvider();
    const registry = new ProviderRegistry([provider]);
    expect(() => registry.register(provider)).toThrow(/Duplicate provider/);
  });
});
