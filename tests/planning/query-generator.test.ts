import { describe, expect, it } from "vitest";
import { generateQueries, renderQueryTemplate } from "../../src/planning/index.js";
import { DomainPackRegistry, mergeDomainPacks } from "../../src/domain/index.js";
import { compileDiscoveryRequest } from "../../src/request/index.js";
import { baseRequest } from "../helpers.js";

describe("query generation", () => {
  it("renders, trims, deduplicates, and limits queries", () => {
    const ir = compileDiscoveryRequest(baseRequest());
    const subproblem = ir.subproblems[0];
    if (!subproblem) throw new Error("Expected subproblem");
    const context = mergeDomainPacks([new DomainPackRegistry().require("content-production")]);
    const generated = generateQueries(ir.request, subproblem, context, 3);
    expect(generated.queries.length).toBeLessThanOrEqual(3);
    expect(new Set(generated.queries.map((item) => item.query.toLowerCase())).size).toBe(
      generated.queries.length,
    );
    expect(generated.queries.every((item) => item.query === item.query.trim())).toBe(true);
  });

  it("skips templates with unresolved required placeholders", () => {
    expect(renderQueryTemplate("{{subject}} {{missing}}", { subject: "video editing" })).toEqual({
      unresolved: ["missing"],
    });
  });
});
