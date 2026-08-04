/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { PassThrough } from "node:stream";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  ExtractionError,
  PublicHttpFetcher,
  PublicUrlSafetyValidator,
  parseExtractionConfiguration,
  readLimitedDecompressedBody,
} from "../../src/extraction/index.js";
import { ScriptedConnector, StaticPublicDnsResolver, usefulHtml } from "./test-helpers.js";

function configuration(overrides: Record<string, string> = {}) {
  return parseExtractionConfiguration({
    DISCOVERY_EXTRACTION_MODE: "selected_public_pages",
    DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "false",
    DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS: "0",
    DISCOVERY_EXTRACTION_TIMEOUT_MS: "1000",
    DISCOVERY_EXTRACTION_MAX_ATTEMPTS: "2",
    ...overrides,
  });
}

function fetcher(
  definitions: ConstructorParameters<typeof ScriptedConnector>[0],
  overrides: Record<string, string> = {},
) {
  const connector = new ScriptedConnector(definitions);
  const resolver = new StaticPublicDnsResolver();
  return {
    connector,
    resolver,
    fetcher: new PublicHttpFetcher(
      configuration(overrides),
      new PublicUrlSafetyValidator(resolver),
      connector,
      () => new Date("2026-08-01T00:00:00.000Z"),
    ),
  };
}

describe("C1-I safe public HTTP fetcher", () => {
  it("fetches successful public HTML with bounded metadata", async () => {
    const runtime = fetcher([{ body: usefulHtml }]);
    const result = await runtime.fetcher.fetch("https://example.com/article");
    expect(result).toMatchObject({
      statusCode: 200,
      finalUrl: "https://example.com/article",
      redirectCount: 0,
      attempts: 1,
      robotsDecision: "not_checked",
    });
    expect(result.downloadedBytes).toBeGreaterThan(200);
    expect(runtime.connector.requests[0]!.headers).not.toHaveProperty("Cookie");
    expect(runtime.connector.requests[0]!.headers).not.toHaveProperty("Authorization");
  });

  it("follows a single validated public redirect", async () => {
    const runtime = fetcher([
      { statusCode: 302, headers: { location: "https://other.example/final" } },
      { body: usefulHtml },
    ]);
    const result = await runtime.fetcher.fetch("https://example.com/start");
    expect(result.finalUrl).toBe("https://other.example/final");
    expect(result.redirectCount).toBe(1);
    expect(runtime.resolver.calls).toEqual(["example.com", "other.example"]);
  });

  it("follows multiple redirects within the configured limit", async () => {
    const runtime = fetcher([
      { statusCode: 301, headers: { location: "/two" } },
      { statusCode: 307, headers: { location: "/three" } },
      { body: usefulHtml },
    ]);
    const result = await runtime.fetcher.fetch("https://example.com/one");
    expect(result.finalUrl).toBe("https://example.com/three");
    expect(result.redirectCount).toBe(2);
  });

  it("blocks a redirect to a private destination before a second connection", async () => {
    const runtime = fetcher([{ statusCode: 302, headers: { location: "http://127.0.0.1/admin" } }]);
    await expect(runtime.fetcher.fetch("https://example.com/start")).rejects.toMatchObject({
      code: "REDIRECT_TARGET_BLOCKED",
    });
    expect(runtime.connector.requests).toHaveLength(1);
  });

  it("detects a redirect loop", async () => {
    const runtime = fetcher([
      { statusCode: 302, headers: { location: "/two" } },
      { statusCode: 302, headers: { location: "/one" } },
    ]);
    await expect(runtime.fetcher.fetch("https://example.com/one")).rejects.toMatchObject({
      code: "REDIRECT_LOOP_DETECTED",
    });
  });

  it("enforces the redirect count limit", async () => {
    const runtime = fetcher(
      [
        { statusCode: 302, headers: { location: "/two" } },
        { statusCode: 302, headers: { location: "/three" } },
      ],
      { DISCOVERY_EXTRACTION_MAX_REDIRECTS: "1" },
    );
    await expect(runtime.fetcher.fetch("https://example.com/one")).rejects.toMatchObject({
      code: "REDIRECT_LIMIT_EXCEEDED",
    });
  });

  it.each([
    [401, "EXTRACTION_LOGIN_REQUIRED"],
    [403, "EXTRACTION_ACCESS_FORBIDDEN"],
    [404, "EXTRACTION_HTTP_ERROR"],
  ])("classifies HTTP %s as %s without retry", async (statusCode, code) => {
    const runtime = fetcher([{ statusCode }]);
    await expect(runtime.fetcher.fetch("https://example.com/page")).rejects.toMatchObject({ code });
    expect(runtime.connector.requests).toHaveLength(1);
  });

  it("retries 503 once and then succeeds", async () => {
    const runtime = fetcher([{ statusCode: 503 }, { body: usefulHtml }]);
    const result = await runtime.fetcher.fetch("https://example.com/page");
    expect(result.attempts).toBe(2);
    expect(runtime.connector.requests).toHaveLength(2);
  });

  it("retries 429 using a bounded Retry-After", async () => {
    const runtime = fetcher([
      { statusCode: 429, headers: { "retry-after": "0" } },
      { body: usefulHtml },
    ]);
    await expect(runtime.fetcher.fetch("https://example.com/page")).resolves.toMatchObject({
      attempts: 2,
    });
  });

  it("rejects an unsupported content type", async () => {
    const runtime = fetcher([
      { headers: { "content-type": "application/pdf" }, body: "%PDF document" },
    ]);
    await expect(runtime.fetcher.fetch("https://example.com/report")).rejects.toMatchObject({
      code: "EXTRACTION_CONTENT_TYPE_UNSUPPORTED",
    });
  });

  it("rejects obvious binary content disguised as HTML", async () => {
    const runtime = fetcher([
      {
        headers: { "content-type": "text/html" },
        body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]),
      },
    ]);
    await expect(runtime.fetcher.fetch("https://example.com/image")).rejects.toMatchObject({
      code: "EXTRACTION_CONTENT_TYPE_MISMATCH",
    });
  });

  it.each([
    ["<html><body>Verify you are human CAPTCHA</body></html>", "EXTRACTION_CHALLENGE_DETECTED"],
    [
      "<html><body>Please enable JavaScript to continue</body></html>",
      "EXTRACTION_JAVASCRIPT_REQUIRED",
    ],
    ["<html><body>Sign in to continue</body></html>", "EXTRACTION_LOGIN_REQUIRED"],
  ])("rejects challenge or access shell as %s", async (body, code) => {
    const runtime = fetcher([{ body }]);
    await expect(runtime.fetcher.fetch("https://example.com/page")).rejects.toMatchObject({ code });
  });

  it("propagates cancellation without retry", async () => {
    const runtime = fetcher([
      {
        error: new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled."),
      },
    ]);
    await expect(runtime.fetcher.fetch("https://example.com/page")).rejects.toMatchObject({
      code: "EXTRACTION_CANCELLED",
    });
    expect(runtime.connector.requests).toHaveLength(1);
  });

  it("honors robots disallow and does not request the page", async () => {
    const connector = new ScriptedConnector([
      {
        headers: { "content-type": "text/plain" },
        body: "User-agent: *\nDisallow: /private",
      },
    ]);
    const resolver = new StaticPublicDnsResolver();
    const runtime = new PublicHttpFetcher(
      configuration({ DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "true" }),
      new PublicUrlSafetyValidator(resolver),
      connector,
    );
    await expect(runtime.fetch("https://example.com/private/page")).rejects.toMatchObject({
      code: "ROBOTS_DISALLOWED",
    });
    expect(connector.requests).toHaveLength(1);
    expect(connector.requests[0]!.destination.url.pathname).toBe("/robots.txt");
  });

  it("continues with a warning when robots is unavailable", async () => {
    const connector = new ScriptedConnector([
      { statusCode: 503 },
      { statusCode: 503 },
      { body: usefulHtml },
    ]);
    const resolver = new StaticPublicDnsResolver();
    const runtime = new PublicHttpFetcher(
      configuration({ DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "true" }),
      new PublicUrlSafetyValidator(resolver),
      connector,
    );
    const result = await runtime.fetch("https://example.com/article");
    expect(result.robotsDecision).toBe("unavailable_allowed_with_warning");
    expect(result.warnings.join(" ")).toMatch(/robots\.txt was unavailable/u);
  });

  it("blocks simulated DNS rebinding before the redirected request connects", async () => {
    let resolutions = 0;
    const resolver = {
      resolve: () => {
        resolutions += 1;
        return Promise.resolve(
          resolutions === 1
            ? [{ address: "93.184.216.34", family: 4 as const }]
            : [{ address: "10.0.0.1", family: 4 as const }],
        );
      },
    };
    const connector = new ScriptedConnector([
      { statusCode: 302, headers: { location: "/rebound" } },
    ]);
    const runtime = new PublicHttpFetcher(
      configuration(),
      new PublicUrlSafetyValidator(resolver),
      connector,
    );
    await expect(runtime.fetch("https://example.com/start")).rejects.toMatchObject({
      code: "REDIRECT_TARGET_BLOCKED",
    });
    expect(resolutions).toBe(2);
    expect(connector.requests).toHaveLength(1);
  });
});

describe("C1-I decompressed response streaming", () => {
  function incoming(body: Uint8Array, headers: Record<string, string>) {
    const stream = new PassThrough() as PassThrough & {
      headers: Record<string, string>;
    };
    stream.headers = headers;
    queueMicrotask(() => stream.end(body));
    return stream;
  }

  it("reads gzip content after decompression", async () => {
    const compressed = gzipSync(Buffer.from("<html><body>Hello</body></html>"));
    const result = await readLimitedDecompressedBody(
      incoming(compressed, { "content-encoding": "gzip" }) as never,
      1024,
    );
    expect(new TextDecoder().decode(result)).toContain("Hello");
  });

  it("rejects an oversized declared body", async () => {
    await expect(
      readLimitedDecompressedBody(
        incoming(new Uint8Array(), { "content-length": "5000" }) as never,
        100,
      ),
    ).rejects.toMatchObject({ code: "EXTRACTION_RESPONSE_TOO_LARGE" });
  });

  it("rejects a streamed decompressed body exceeding the limit", async () => {
    const compressed = gzipSync(Buffer.from("x".repeat(5000)));
    await expect(
      readLimitedDecompressedBody(
        incoming(compressed, { "content-encoding": "gzip" }) as never,
        100,
      ),
    ).rejects.toMatchObject({ code: "EXTRACTION_RESPONSE_TOO_LARGE" });
  });
});
