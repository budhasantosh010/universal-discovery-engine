import { describe, expect, it } from "vitest";
import { RobotsClient, robotsAllows } from "../../src/extraction/index.js";

describe("C1-I robots policy", () => {
  it("allows a path with no matching disallow rule", () => {
    expect(
      robotsAllows("User-agent: *\nDisallow: /private", "UniversalDiscoveryEngine/1.0", "/public"),
    ).toBe(true);
  });

  it("disallows a matching wildcard rule", () => {
    expect(
      robotsAllows(
        "User-agent: *\nDisallow: /private",
        "UniversalDiscoveryEngine/1.0",
        "/private/page",
      ),
    ).toBe(false);
  });

  it("uses the named user-agent group before wildcard", () => {
    const text = [
      "User-agent: UniversalDiscoveryEngine",
      "Disallow: /engine-blocked",
      "User-agent: *",
      "Disallow: /wildcard-blocked",
    ].join("\n");
    expect(robotsAllows(text, "UniversalDiscoveryEngine/1.0", "/engine-blocked")).toBe(false);
    expect(robotsAllows(text, "UniversalDiscoveryEngine/1.0", "/wildcard-blocked")).toBe(true);
  });

  it("prefers the longest matching allow rule", () => {
    const text = "User-agent: *\nDisallow: /docs\nAllow: /docs/public";
    expect(robotsAllows(text, "UniversalDiscoveryEngine/1.0", "/docs/public/page")).toBe(true);
  });

  it("treats an empty disallow value as allowed", () => {
    expect(
      robotsAllows("User-agent: *\nDisallow:", "UniversalDiscoveryEngine/1.0", "/anything"),
    ).toBe(true);
  });

  it("caches one robots retrieval per origin", async () => {
    const client = new RobotsClient("UniversalDiscoveryEngine/1.0", "allow_with_warning");
    let calls = 0;
    const fetchRobots = () => {
      calls += 1;
      return Promise.resolve({ statusCode: 200, body: "User-agent: *\nAllow: /" });
    };
    await client.decision(new URL("https://example.com/one"), fetchRobots);
    await client.decision(new URL("https://example.com/two"), fetchRobots);
    expect(calls).toBe(1);
  });

  it("allows with a warning when robots is unavailable under the default policy", async () => {
    const client = new RobotsClient("UniversalDiscoveryEngine/1.0", "allow_with_warning");
    await expect(
      client.decision(new URL("https://example.com/page"), () =>
        Promise.reject(new Error("offline")),
      ),
    ).resolves.toMatchObject({ decision: "unavailable_allowed_with_warning" });
  });

  it("denies when robots is unavailable under deny policy", async () => {
    const client = new RobotsClient("UniversalDiscoveryEngine/1.0", "deny");
    await expect(
      client.decision(new URL("https://example.com/page"), () =>
        Promise.reject(new Error("offline")),
      ),
    ).resolves.toEqual({ decision: "disallowed" });
  });

  it("treats robots 404 as allowed", async () => {
    const client = new RobotsClient("UniversalDiscoveryEngine/1.0", "deny");
    await expect(
      client.decision(new URL("https://example.com/page"), () =>
        Promise.resolve({
          statusCode: 404,
          body: "",
        }),
      ),
    ).resolves.toEqual({ decision: "allowed" });
  });
});
