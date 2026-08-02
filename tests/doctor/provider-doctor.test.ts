import { describe, expect, it, vi } from "vitest";
import {
  formatProviderDoctorResults,
  parseProviderDoctorArguments,
  providerDoctorSucceeded,
  runProviderDoctor,
} from "../../src/doctor/index.js";
import { fetchInputUrl } from "../fetch-helpers.js";

function environment(): NodeJS.ProcessEnv {
  return {
    DISCOVERY_PROVIDER_MODE: "fixture_only",
    DISCOVERY_LIVE_PROVIDERS:
      "hacker_news_algolia,hacker_news_firebase,tavily_search,brave_web_search",
    DISCOVERY_TAVILY_API_KEY: "fake-tavily-doctor-secret",
    DISCOVERY_BRAVE_API_KEY: "fake-brave-doctor-secret",
    DISCOVERY_HTTP_TIMEOUT_MS: "1000",
    DISCOVERY_HTTP_MAX_ATTEMPTS: "2",
    DISCOVERY_HTTP_CONCURRENCY: "2",
  };
}

describe("provider doctor", () => {
  it("rejects unknown options and credit consumption without live mode", () => {
    expect(() => parseProviderDoctorArguments(["--unknown"])).toThrow();
    expect(() => parseProviderDoctorArguments(["--consume-credit"])).toThrow();
    expect(parseProviderDoctorArguments(["--live", "--consume-credit"])).toEqual({
      live: true,
      consumeCredit: true,
    });
  });

  it("performs configuration-only checks without network requests by default", async () => {
    const fetchImplementation = vi.fn<typeof fetch>();
    const args = parseProviderDoctorArguments([]);
    const results = await runProviderDoctor({
      args,
      environment: environment(),
      dependencies: { fetchImplementation },
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
    expect(results).toHaveLength(4);
    expect(providerDoctorSucceeded(results, args)).toBe(true);
    const output = formatProviderDoctorResults(results);
    expect(output).not.toContain("fake-tavily-doctor-secret");
    expect(output).not.toContain("fake-brave-doctor-secret");
  });

  it("checks public HN and Tavily usage without consuming Brave credit", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("hn.algolia.com")) return Promise.resolve(new Response('{"hits":[]}'));
      if (url.includes("maxitem")) return Promise.resolve(new Response("123456"));
      if (url.includes("api.tavily.com/usage")) {
        return Promise.resolve(new Response('{"key":{"usage":1}}'));
      }
      return Promise.reject(new Error("unexpected request"));
    });
    const args = parseProviderDoctorArguments(["--live"]);
    const results = await runProviderDoctor({
      args,
      environment: environment(),
      dependencies: { fetchImplementation, delay: () => Promise.resolve(), now: () => 100 },
    });
    expect(fetchImplementation).toHaveBeenCalledTimes(3);
    expect(results.find((result) => result.provider === "brave_web_search")).toMatchObject({
      reachable: null,
      status: "live credit check skipped",
    });
    expect(providerDoctorSucceeded(results, args)).toBe(true);
  });

  it("performs one bounded Brave request only with explicit credit consent", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("hn.algolia.com")) return Promise.resolve(new Response('{"hits":[]}'));
      if (url.includes("maxitem")) return Promise.resolve(new Response("123456"));
      if (url.includes("api.tavily.com/usage")) return Promise.resolve(new Response("{}"));
      if (url.includes("api.search.brave.com")) {
        expect(new URL(url).searchParams.get("count")).toBe("1");
        return Promise.resolve(new Response('{"web":{"results":[]}}'));
      }
      return Promise.reject(new Error("unexpected request"));
    });
    const args = parseProviderDoctorArguments(["--live", "--consume-credit"]);
    const results = await runProviderDoctor({
      args,
      environment: environment(),
      dependencies: { fetchImplementation, delay: () => Promise.resolve(), now: () => 100 },
    });
    expect(fetchImplementation).toHaveBeenCalledTimes(4);
    expect(providerDoctorSucceeded(results, args)).toBe(true);
    expect(JSON.stringify(results)).not.toContain("fake-brave-doctor-secret");
  });
});
