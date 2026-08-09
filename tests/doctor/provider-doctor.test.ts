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

function githubResponse(url: string): Response | undefined {
  if (url === "https://api.github.com/rate_limit") {
    return new Response(
      JSON.stringify({
        resources: {
          core: { limit: 60, remaining: 59, reset: 1893456000, used: 1 },
          search: { limit: 10, remaining: 9, reset: 1893456000, used: 1 },
        },
      }),
      {
        headers: {
          "content-type": "application/json",
          "x-ratelimit-resource": "core",
          "x-ratelimit-limit": "60",
          "x-ratelimit-remaining": "59",
          "x-ratelimit-used": "1",
          "x-ratelimit-reset": "1893456000",
        },
      },
    );
  }
  if (url === "https://api.github.com/repos/microsoft/TypeScript") {
    return new Response(
      JSON.stringify({
        id: 20929025,
        name: "TypeScript",
        full_name: "microsoft/TypeScript",
        private: false,
        visibility: "public",
        owner: { login: "microsoft" },
        html_url: "https://github.com/microsoft/TypeScript",
        description: "TypeScript is a superset of JavaScript.",
        fork: false,
        archived: false,
        disabled: false,
        topics: ["typescript"],
      }),
      {
        headers: {
          "content-type": "application/json",
          "x-ratelimit-resource": "core",
          "x-ratelimit-limit": "60",
          "x-ratelimit-remaining": "58",
          "x-ratelimit-used": "2",
          "x-ratelimit-reset": "1893456000",
        },
      },
    );
  }
  return undefined;
}

function specializedResponse(url: string): Response | undefined {
  if (url.includes("export.arxiv.org/api/query")) {
    return new Response(
      '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>https://arxiv.org/abs/2608.00001</id><updated>2026-08-08T00:00:00Z</updated><published>2026-08-08T00:00:00Z</published><title>Artificial intelligence benchmark</title><summary>A current AI benchmark.</summary><author><name>Doctor Test</name></author><link href="https://arxiv.org/abs/2608.00001" rel="alternate"/></entry></feed>',
      { headers: { "content-type": "application/atom+xml" } },
    );
  }
  if (url === "https://www.techmeme.com/") {
    return new Response("<!doctype html><title>Techmeme</title>", {
      headers: { "content-type": "text/html" },
    });
  }
  return undefined;
}

function redditResponse(url: string): Response | undefined {
  if (url.includes("reddit.com/r/typescript/search.rss")) {
    return new Response(
      '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>TypeScript discussion</title><link href="https://www.reddit.com/r/typescript/comments/abc123/example/"/><updated>2026-08-03T00:00:00Z</updated><category term="r/typescript"/></entry></feed>',
      { headers: { "content-type": "application/atom+xml" } },
    );
  }
  if (url.includes("reddit.com/svc/shreddit/community-more-posts/top/")) {
    return new Response(
      '<shreddit-post score="10" comment-count="2" post-title="TypeScript discussion" permalink="/r/typescript/comments/abc123/example/" subreddit-name="typescript"></shreddit-post>',
      { headers: { "content-type": "text/html" } },
    );
  }
  if (url.includes("reddit.com/svc/shreddit/comments/r/typescript/t3_abc123")) {
    return new Response(
      '<div total-comments="1"></div><shreddit-comment thingid="t1_c1" author="safe-user" score="2"><div id="t1_c1-post-rtjson-content"><p>TypeScript discussion</p></div></shreddit-comment>',
      { headers: { "content-type": "text/html" } },
    );
  }
  if (url.includes("arctic-shift.photon-reddit.com/api/posts/ids")) {
    return jsonResponse('{"data":[{"id":"abc123","score":10,"num_comments":2}]}');
  }
  return undefined;
}

describe("provider doctor V2", () => {
  it("rejects unknown options and credit consumption without live mode", () => {
    expect(() => parseProviderDoctorArguments(["--unknown"])).toThrow();
    expect(() => parseProviderDoctorArguments(["--consume-credit"])).toThrow();
    expect(() =>
      parseProviderDoctorArguments([
        "--reddit-thread",
        "https://www.reddit.com/r/typescript/comments/abc123/example/",
      ]),
    ).toThrow(/requires --live/u);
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
    expect(report.providers).toHaveLength(36);
    expect(
      report.providers.find((provider) => provider.providerId === "arxiv_public_api"),
    ).toMatchObject({ healthState: "healthy", paidRequestConsumed: false });
    expect(
      report.providers.find((provider) => provider.providerId === "techmeme_public_archive"),
    ).toMatchObject({ healthState: "healthy", paidRequestConsumed: false });
    expect(
      report.providers.find((provider) => provider.providerId === "digg_ai_clusters"),
    ).toMatchObject({ healthState: "dependency_missing", paidRequestConsumed: false });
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
      const reddit = redditResponse(url);
      if (reddit !== undefined) return Promise.resolve(reddit);
      const github = githubResponse(url);
      if (github !== undefined) return Promise.resolve(github);
      const specialized = specializedResponse(url);
      if (specialized !== undefined) return Promise.resolve(specialized);
      return Promise.reject(new Error(`unexpected request ${url}`));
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
    expect(fetchImplementation).toHaveBeenCalledTimes(8);
    expect(report.mode).toBe("free_live_probe");
    expect(report.paidRequestsConsumed).toBe(0);
    expect(
      report.providers.find((provider) => provider.providerId === "tavily_search"),
    ).toMatchObject({
      liveProbePerformed: false,
      paidRequestConsumed: false,
    });
    expect(
      report.providers.find((provider) => provider.providerId === "github_repository_search"),
    ).toMatchObject({
      healthState: "healthy",
      liveProbePerformed: true,
      paidRequestConsumed: false,
    });
    expect(providerDoctorSucceeded(report)).toBe(true);
  });

  it("probes Reddit comments and Arctic only when one reviewed safe thread is supplied", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("hn.algolia.com")) return Promise.resolve(jsonResponse('{"hits":[]}'));
      if (url.includes("maxitem")) return Promise.resolve(jsonResponse("123456"));
      const reddit = redditResponse(url);
      if (reddit !== undefined) return Promise.resolve(reddit);
      const github = githubResponse(url);
      if (github !== undefined) return Promise.resolve(github);
      const specialized = specializedResponse(url);
      if (specialized !== undefined) return Promise.resolve(specialized);
      return Promise.reject(new Error(`unexpected request ${url}`));
    });
    const report = await runProviderDoctor({
      args: parseProviderDoctorArguments([
        "--live",
        "--reddit-thread",
        "https://www.reddit.com/r/typescript/comments/abc123/example/",
      ]),
      environment: environment(),
      dependencies: {
        fetchImplementation,
        delay: () => Promise.resolve(),
        now: () => 100,
        nowIso: () => "2026-08-03T00:00:00.000Z",
      },
    });
    expect(fetchImplementation).toHaveBeenCalledTimes(10);
    expect(report.paidRequestsConsumed).toBe(0);
    expect(
      report.providers.find((provider) => provider.providerId === "reddit_shreddit_comments"),
    ).toMatchObject({ healthState: "healthy", liveProbePerformed: true });
    expect(
      report.providers.find((provider) => provider.providerId === "reddit_arctic_score_backfill"),
    ).toMatchObject({ healthState: "healthy", liveProbePerformed: true });
  });

  it("performs one bounded Tavily and Brave request only with explicit consent", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = fetchInputUrl(input);
      if (url.includes("hn.algolia.com")) return Promise.resolve(jsonResponse('{"hits":[]}'));
      if (url.includes("maxitem")) return Promise.resolve(jsonResponse("123456"));
      const reddit = redditResponse(url);
      if (reddit !== undefined) return Promise.resolve(reddit);
      const github = githubResponse(url);
      if (github !== undefined) return Promise.resolve(github);
      const specialized = specializedResponse(url);
      if (specialized !== undefined) return Promise.resolve(specialized);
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
    expect(fetchImplementation).toHaveBeenCalledTimes(10);
    expect(report.mode).toBe("paid_live_probe");
    expect(report.paidRequestsConsumed).toBe(2);
    expect(providerDoctorSucceeded(report)).toBe(true);
    expect(JSON.stringify(report)).not.toContain("fake-brave-doctor-secret");
    expect(JSON.stringify(report)).not.toContain("fake-tavily-doctor-secret");
  });
});
