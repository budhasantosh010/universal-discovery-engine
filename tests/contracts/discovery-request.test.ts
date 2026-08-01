import { describe, expect, it } from "vitest";
import { DiscoveryRequestV1Schema } from "../../src/contracts/index.js";
import { baseRequest } from "../helpers.js";

describe("DiscoveryRequestV1", () => {
  it("validates a fixture-only request", () => {
    expect(DiscoveryRequestV1Schema.parse(baseRequest()).providerPreference).toBe("fixture_only");
  });

  it("rejects unsupported schema versions and empty descriptions", () => {
    expect(() =>
      DiscoveryRequestV1Schema.parse({ ...baseRequest(), schemaVersion: "2.0" }),
    ).toThrow();
    expect(() => DiscoveryRequestV1Schema.parse({ ...baseRequest(), description: " " })).toThrow();
  });
});
