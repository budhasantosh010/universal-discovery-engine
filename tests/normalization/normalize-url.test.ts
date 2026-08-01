import { describe, expect, it } from "vitest";
import { normalizeUrl } from "../../src/normalization/index.js";

describe("URL normalization", () => {
  it("removes tracking, fragments, trailing slashes, and normalizes host casing", () => {
    expect(normalizeUrl("https://EXAMPLE.invalid/path/?utm_source=test&b=2&a=1#fragment")).toBe(
      "https://example.invalid/path?a=1&b=2",
    );
  });

  it("rejects invalid URLs", () => {
    expect(() => normalizeUrl("not a URL")).toThrow();
  });
});
