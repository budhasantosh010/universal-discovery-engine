import { describe, expect, it } from "vitest";
import { filterSourceAtlas, FIXTURE_SOURCE_ATLAS } from "../../src/sources/index.js";

describe("Source Atlas filtering", () => {
  it("filters by pack and source zone", () => {
    const filtered = filterSourceAtlas(
      FIXTURE_SOURCE_ATLAS,
      ["bio-science"],
      ["research_patents_trials", "procurement_tenders"],
    );
    expect(filtered.map((entry) => entry.id)).toEqual(["fixture-research"]);
  });
});
