import { describe, expect, it } from "vitest";
import { planSignalIntents } from "../../src/planning/index.js";
import { DomainPackRegistry, mergeDomainPacks } from "../../src/domain/index.js";
import { compileDiscoveryRequest } from "../../src/request/index.js";
import { baseRequest } from "../helpers.js";

describe("signal planner", () => {
  it("combines subproblem intent with domain signals deterministically", () => {
    const ir = compileDiscoveryRequest(baseRequest());
    const subproblem = ir.subproblems[0];
    if (!subproblem) throw new Error("Expected subproblem");
    const context = mergeDomainPacks([new DomainPackRegistry().require("content-production")]);
    const signals = planSignalIntents(subproblem, context);
    expect(signals[0]).toBe(subproblem.signalIntent);
    expect(new Set(signals).size).toBe(signals.length);
  });
});
