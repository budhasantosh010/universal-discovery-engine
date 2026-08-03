import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DiscoveryRequestV1Schema,
  SearchResultsArtifactV2Schema,
} from "../../src/contracts/index.js";
import { LiveProviderRunTelemetryV1Schema } from "../../src/execution/index.js";
import { parseCliArguments } from "../../src/cli/arguments.js";
import { runDiscoveryFromFile, telemetryOutputPath } from "../../src/cli/run-discovery.js";
import { fetchInputUrl } from "../fetch-helpers.js";
import { baseRequest } from "../helpers.js";

const directories: string[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("live CLI mode", () => {
  it("parses provider mode without creating a competing command", () => {
    expect(
      parseCliArguments([
        "request.json",
        "--provider-mode",
        "live_search",
        "--output",
        "artifact.json",
      ]),
    ).toEqual({
      inputPath: "request.json",
      providerMode: "live_search",
      outputPath: "artifact.json",
    });
    expect(() => parseCliArguments(["request.json", "--provider-mode", "automatic"])).toThrow();
  });

  it("keeps fixture mode as default and writes no live sidecar", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-fixture-cli-"));
    directories.push(directory);
    const requestPath = join(directory, "request.json");
    const outputPath = join(directory, "fixture.search-results.v2.json");
    await writeFile(requestPath, JSON.stringify(baseRequest()), "utf8");
    const run = await runDiscoveryFromFile(requestPath, outputPath, { environment: {} });
    expect(run.providerMode).toBe("fixture_only");
    expect("telemetryPath" in run).toBe(false);
    const artifact = SearchResultsArtifactV2Schema.parse(
      JSON.parse(await readFile(outputPath, "utf8")) as unknown,
    );
    expect(artifact.summary.providersUsed).toEqual(["fixture_search_provider"]);
  });

  it("overrides only frozen request mode fields and writes secret-free live telemetry", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-live-cli-"));
    directories.push(directory);
    const requestPath = join(directory, "request.json");
    const outputPath = join(directory, "live.search-results.v2.json");
    await writeFile(requestPath, JSON.stringify(baseRequest()), "utf8");
    const tavilySecret = "fake-tavily-cli-secret";
    const braveSecret = "fake-brave-cli-secret";
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation((input) => {
        const url = fetchInputUrl(input);
        if (url.includes("hn.algolia.com")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                hits: [
                  {
                    objectID: "101",
                    title: "Editing pain",
                    story_text: "Manual workflow",
                    url: "https://example.com/hn",
                    _tags: ["story"],
                  },
                ],
              }),
            ),
          );
        }
        if (url.includes("hacker-news.firebaseio.com")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                id: 101,
                type: "story",
                title: "Editing pain",
                url: "https://example.com/hn",
              }),
            ),
          );
        }
        if (url.includes("api.tavily.com")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    title: "Editing workflow",
                    url: "https://example.com/live",
                    content: "Manual workflow pain",
                  },
                ],
                usage: { credits: 1 },
              }),
            ),
          );
        }
        if (url.includes("api.search.brave.com")) {
          return Promise.resolve(new Response('{"web":{"results":[]}}'));
        }
        return Promise.reject(new Error("unexpected URL"));
      }),
    );
    const run = await runDiscoveryFromFile(requestPath, outputPath, {
      providerMode: "live_search",
      providerPolicy: "paid_deep",
      environment: {
        DISCOVERY_TAVILY_API_KEY: tavilySecret,
        DISCOVERY_BRAVE_API_KEY: braveSecret,
        DISCOVERY_PROVIDER_MODE: "fixture_only",
        DISCOVERY_LIVE_PROVIDERS:
          "hacker_news_algolia,hacker_news_firebase,tavily_search,brave_web_search",
        DISCOVERY_BROAD_PROVIDER_STRATEGY: "fanout",
        DISCOVERY_HTTP_MAX_ATTEMPTS: "1",
      },
    });
    expect("telemetryPath" in run).toBe(true);
    const artifact = SearchResultsArtifactV2Schema.parse(
      JSON.parse(await readFile(outputPath, "utf8")) as unknown,
    );
    expect(artifact.discoveryMode).toBe("paid_deep");
    expect(artifact.summary.providersUsed).not.toContain("fixture_search_provider");
    const telemetryPath = telemetryOutputPath(outputPath);
    const telemetrySource = await readFile(telemetryPath, "utf8");
    const telemetry = LiveProviderRunTelemetryV1Schema.parse(
      JSON.parse(telemetrySource) as unknown,
    );
    expect(telemetry.providerMode).toBe("live_search");
    expect(telemetry.usage.tavilyCredits).toBeGreaterThanOrEqual(1);
    expect(telemetrySource).not.toContain(tavilySecret);
    expect(telemetrySource).not.toContain(braveSecret);
    expect(await readFile(requestPath, "utf8")).not.toContain("paid_allowed");
    expect(
      DiscoveryRequestV1Schema.parse(JSON.parse(await readFile(requestPath, "utf8")))
        .providerPreference,
    ).toBe("fixture_only");
  });
});
