import { describe, expect, it } from "vitest";
import { DiscoveryRequestV1Schema } from "../../src/contracts/index.js";
import { baseRequest } from "../helpers.js";

describe("geography validation", () => {
  it.each([
    { latitude: 91 },
    { latitude: -91 },
    { longitude: 181 },
    { longitude: -181 },
    { radiusKm: 0 },
  ])("rejects invalid geography %#", (geography) => {
    expect(() => DiscoveryRequestV1Schema.parse(baseRequest({ geography }))).toThrow();
  });

  it("accepts valid coordinates and radius", () => {
    const geography = { latitude: 40.7, longitude: -74, radiusKm: 25 };
    expect(DiscoveryRequestV1Schema.parse(baseRequest({ geography })).geography).toEqual(geography);
  });
});
