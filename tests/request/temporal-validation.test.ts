import { describe, expect, it } from "vitest";
import { DiscoveryRequestV1Schema } from "../../src/contracts/index.js";
import { baseRequest } from "../helpers.js";

describe("temporal validation", () => {
  it("rejects start dates after end dates", () => {
    expect(() =>
      DiscoveryRequestV1Schema.parse(
        baseRequest({
          temporal: {
            intent: "historical",
            startDate: "2026-08-01T00:00:00.000Z",
            endDate: "2026-01-01T00:00:00.000Z",
          },
        }),
      ),
    ).toThrow(/endDate/);
  });
});
