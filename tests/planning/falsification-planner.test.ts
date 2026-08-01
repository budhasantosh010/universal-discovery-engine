import { describe, expect, it } from "vitest";
import { buildFalsificationPlan } from "../../src/planning/index.js";

describe("falsification planner", () => {
  it("creates explicit negative query families", () => {
    const plan = buildFalsificationPlan("video editing", ["podcast agency"]);
    expect(plan.negativeQueries).toHaveLength(4);
    expect(plan.negativeQueries.join(" ")).toMatch(
      /internal team|long-term vendor|stopped using|closed/,
    );
    expect(plan.failureCondition).toMatch(/contradicted/);
  });
});
