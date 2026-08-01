import { describe, expect, it } from "vitest";
import { compileDiscoveryRequest } from "../../src/request/index.js";
import { baseRequest } from "../helpers.js";

describe("request compiler", () => {
  it("preserves original description, normalizes input, and creates a stable ID", () => {
    const input = baseRequest({
      description: "  Find   fixture agencies  ",
      languages: ["en", "en", "  fr  "],
    });
    const first = compileDiscoveryRequest(input);
    const second = compileDiscoveryRequest(input);
    expect(first.originalDescription).toBe("  Find   fixture agencies  ");
    expect(first.request.description).toBe("Find fixture agencies");
    expect(first.request.languages).toEqual(["en", "fr"]);
    expect(first.request.requestId).toBe(second.request.requestId);
    expect(first.subproblems.length).toBeGreaterThanOrEqual(5);
  });
});
