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

function jsonResponse(body: string): Response {
  return new Response(body, { headers: { "content-type": "application/json" } });
}

describe("provider doctor V2", () => {
  it("rejects unknown options and credit consumption without live mode", () => {
    expect(() => parseProviderDoctorArguments(["--unknown"])).toThrow();
    expect(() => parseProviderDoctorArguments(["--consume-credit"])).toThrow();
    expect(parseProviderDoctorArguments(["--live", "--consume-credit"])).toEqual({
      live: true,
      consumeCredit: true,
    });
  });

  it("produces a configuration-only health report without network requests", async () => {
    const fetchImplementation = vi.fn<typeof fetch>();
    const report = await runProviderDoctor({
      args: parseProviderDoctorArguments([]),
      environment: environment(),
      dependencies: { fetchImplementation, nowIso: () => "2026-08-03T00:00:00.000Z" },
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
    expect(report.artifactKind).toBe("provider_health_report.v1");
    expect(report.mode).toBe("configuration_only");
    expect(report.providers).toHaveLength(14);
    expect(report.paidRequestsConsumed).toBe(0);
    expect(providerDoctorSucceeded(report)).toBe(true);
    const output = formatProviderDoctorResults(report);
    expect(output).not.toContain("fake-tavily-doctor-secret");
    expect(output).not.toContain("fake-brave-doctor-secret");
  });

  it("free live mode probes public providers and consumes no paid request", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("hn.algolia.com")) return Promise.resolve(jsonResponse('{"hits":[]}'));
      if (url.includes("maxitem")) return Promise.resolve(jsonResponse("123456"));
      return Promise.reject(new Error("unexpected request"));
    });
    const report = await runProviderDoctor({
      args: parseProviderDoctorArguments(["--live"]),
      environment: environment(),
      dependencies: {
        fetchImplementation,
        delay: () => Promise.resolve(),
        now: () => 100,
        nowIso: () => "2026-08-03T00:00:00.000Z",
      },
    });
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
    expect(report.mode).toBe("free_live_probe");
    expect(report.paidRequestsConsumed).toBe(0);
    expect(
      report.providers.find((provider) => provider.providerId === "tavily_search"),
    ).toMatchObject({
      liveProbePerformed: false,
      paidRequestConsumed: false,
    });
    expect(providerDoctorSucceeded(report)).toBe(true);
  });

  it("performs one bounded Tavily and Brave request only with explicit consent", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("hn.algolia.com")) return Promise.resolve(jsonResponse('{"hits":[]}'));
      if (url.includes("maxitem")) return Promise.resolve(jsonResponse("123456"));
      if (url.includes("api.tavily.com/search")) {
        return Promise.resolve(
          jsonResponse('{"query":"video","results":[],"usage":{"credits":1}}'),
        );
      }
      if (url.includes("api.search.brave.com")) {
        expect(new URL(url).searchParams.get("count")).toBe("1");
        return Promise.resolve(jsonResponse('{"web":{"results":[]}}'));
      }
      return Promise.reject(new Error("unexpected request"));
    });
    const report = await runProviderDoctor({
      args: parseProviderDoctorArguments(["--live", "--consume-credit"]),
      environment: environment(),
      dependencies: {
        fetchImplementation,
        delay: () => Promise.resolve(),
        now: () => 100,
        nowIso: () => "2026-08-03T00:00:00.000Z",
      },
    });
    expect(fetchImplementation).toHaveBeenCalledTimes(4);
    expect(report.mode).toBe("paid_live_probe");
    expect(report.paidRequestsConsumed).toBe(2);
    expect(providerDoctorSucceeded(report)).toBe(true);
    expect(JSON.stringify(report)).not.toContain("fake-brave-doctor-secret");
    expect(JSON.stringify(report)).not.toContain("fake-tavily-doctor-secret");
  });
});
