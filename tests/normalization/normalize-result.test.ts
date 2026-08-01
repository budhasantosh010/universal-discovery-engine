import { describe, expect, it } from "vitest";
import type { RawSearchResultV1 } from "../../src/contracts/index.js";
import { normalizeResult } from "../../src/normalization/index.js";

const raw: RawSearchResultV1 = {
  providerResultId: "fixture_1",
  queryId: "query_1",
  query: "  fixture   query ",
  providerId: "fixture_search_provider",
  providerCategory: "fixture",
  discoveryGoal: "customer_opportunities",
  searchMethod: "keyword_search",
  sourceZone: "general_web",
  signalIntent: "direct_purchase",
  title: "  Fixture   title ",
  snippet: " Fixture   data only. ",
  url: "https://EXAMPLE.invalid/path?utm_source=x#fragment",
  authorOrCompany: " Fixture Company ",
  publishedAt: "2026-07-01T00:00:00Z",
  discoveredAt: "2026-08-01T00:00:00Z",
  domainPackIds: ["generic-business"],
  raw: { fixture: true },
};

describe("result normalization", () => {
  it("normalizes without mutating provider input", () => {
    const original = structuredClone(raw);
    const result = normalizeResult(raw);
    expect(result).toMatchObject({
      title: "Fixture title",
      query: "fixture query",
      domain: "example.invalid",
      url: "https://example.invalid/path",
    });
    expect(raw).toEqual(original);
  });
});
