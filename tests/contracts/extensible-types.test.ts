import { describe, expect, it } from "vitest";
import {
  SearchMethodSchema,
  SignalIntentSchema,
  SourceZoneSchema,
} from "../../src/contracts/index.js";

describe("extensible known-or-custom types", () => {
  it.each([
    [SourceZoneSchema, "custom:municipal_registry"],
    [SearchMethodSchema, "custom:graph_lookup"],
    [SignalIntentSchema, "custom:grant_signal"],
  ])("accepts normalized custom values", (schema, value) => {
    expect(schema.parse(value)).toBe(value);
  });

  it.each(["custom:", "custom:   ", "custom:Bad Value", "custom:hyphen-value"])(
    "rejects malformed custom value %s",
    (value) => {
      expect(() => SourceZoneSchema.parse(value)).toThrow();
    },
  );
});
