import { describe, expect, it } from "vitest";
import { compileDiscoveryRequest } from "../../src/request/index.js";
import { baseRequest } from "../helpers.js";

describe("subproblem generator", () => {
  it("creates customer and falsification subproblems", () => {
    const ir = compileDiscoveryRequest(baseRequest());
    expect(ir.subproblems.some((item) => item.negative)).toBe(true);
    expect(ir.subproblems.some((item) => item.signalIntent === "hiring")).toBe(true);
  });

  it("creates procurement-specific subproblems", () => {
    const ir = compileDiscoveryRequest(baseRequest({ goal: "procurement_discovery" }));
    expect(
      ir.subproblems.filter((item) => item.signalIntent === "procurement").length,
    ).toBeGreaterThan(1);
  });
});
