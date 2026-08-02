import { describe, expect, it } from "vitest";
import {
  redactSensitiveString,
  redactSensitiveValue,
  safeErrorMessage,
} from "../../src/http/index.js";

const tavily = "fake-tavily-secret";
const brave = "fake-brave-secret";

describe("secret redaction", () => {
  it("removes provider keys, bearer values, and sensitive headers", () => {
    const value = redactSensitiveValue(
      {
        Authorization: `Bearer ${tavily}`,
        "X-Subscription-Token": brave,
        nested: { message: `failed ${tavily} ${brave}` },
      },
      [tavily, brave],
    );
    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain(tavily);
    expect(serialized).not.toContain(brave);
    expect(serialized).toContain("[REDACTED]");
  });

  it("redacts Error messages and standalone bearer tokens", () => {
    expect(safeErrorMessage(new Error(`Bearer ${tavily}`), [tavily])).not.toContain(tavily);
    expect(redactSensitiveString(`Authorization: Bearer ${brave}`, [brave])).not.toContain(brave);
  });
});
