import { describe, expect, it } from "vitest";
import { buildSearchPlans } from "../../src/planning/index.js";
import { DomainPackRegistry, mergeDomainPacks } from "../../src/domain/index.js";
import { compileDiscoveryRequest } from "../../src/request/index.js";
import { baseRequest } from "../helpers.js";

describe("search plan builder", () => {
  it("builds structured fixture-only plans with stop policies", () => {
    const ir = compileDiscoveryRequest(baseRequest());
    const context = mergeDomainPacks([new DomainPackRegistry().require("content-production")]);
    const result = buildSearchPlans(ir, context);
    expect(result.plans.length).toBeGreaterThan(0);
    expect(result.plans.every((plan) => plan.providerPreference === "fixture_only")).toBe(true);
    expect(result.plans.every((plan) => plan.stopPolicy.maximumExpansionDepth === 0)).toBe(true);
    expect(result.plans.some((plan) => plan.negative)).toBe(true);
    expect(
      new Set(result.plans.map((plan) => `${plan.query}|${plan.sourceZone}|${plan.signalIntent}`))
        .size,
    ).toBe(result.plans.length);
    expect(result.skippedSourceZones).toEqual([]);
  });

  it("records Source Atlas gaps instead of creating unsupported plans", () => {
    const ir = compileDiscoveryRequest(baseRequest());
    const context = mergeDomainPacks([new DomainPackRegistry().require("content-production")]);
    const result = buildSearchPlans(ir, context, ["job_boards"]);
    expect(result.plans.every((plan) => plan.sourceZone === "job_boards")).toBe(true);
    expect(result.skippedSourceZones.length).toBeGreaterThan(0);
    expect(result.skippedSourceZones.some((gap) => gap.sourceZone === "company_websites")).toBe(
      true,
    );
  });
});
