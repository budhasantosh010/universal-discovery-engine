import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ProviderHttpClient, ProviderHttpError } from "../../src/http/index.js";

const schema = z.object({ ok: z.boolean() });

function client(
  fetchImplementation: typeof fetch,
  overrides: Partial<ConstructorParameters<typeof ProviderHttpClient>[0]> = {},
) {
  return new ProviderHttpClient({
    timeoutMs: 100,
    maxAttempts: 2,
    concurrency: 2,
    fetchImplementation,
    delay: () => Promise.resolve(),
    now: (() => {
      let now = 0;
      return () => (now += 10);
    })(),
    ...overrides,
  });
}

function response(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, { status, headers });
}

describe("provider HTTP client", () => {
  it("parses a validated JSON response", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(response('{"ok":true}'));
    const result = await client(fetchImplementation).requestJson({
      providerId: "test_provider",
      url: "https://example.invalid",
      schema,
    });
    expect(result.data).toEqual({ ok: true });
    expect(result.attempts).toBe(1);
  });

  it.each([429, 500, 502, 503, 504])("retries HTTP %s", async (status) => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response("{}", status, status === 429 ? { "retry-after": "1" } : {}))
      .mockResolvedValueOnce(response('{"ok":true}'));
    const delay = vi.fn(() => Promise.resolve());
    const result = await client(fetchImplementation, { delay }).requestJson({
      providerId: "test_provider",
      url: "https://example.invalid",
      schema,
    });
    expect(result.attempts).toBe(2);
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 404])("does not retry HTTP %s", async (status) => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(response("{}", status));
    await expect(
      client(fetchImplementation).requestJson({
        providerId: "test_provider",
        url: "https://example.invalid",
        schema,
      }),
    ).rejects.toMatchObject({ details: { statusCode: status, retryable: false } });
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });

  it("retries connection failures", async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce(response('{"ok":true}'));
    const result = await client(fetchImplementation).requestJson({
      providerId: "test_provider",
      url: "https://example.invalid",
      schema,
    });
    expect(result.attempts).toBe(2);
  });

  it("times out bounded requests", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    await expect(
      client(fetchImplementation, { timeoutMs: 5, maxAttempts: 1 }).requestJson({
        providerId: "test_provider",
        url: "https://example.invalid",
        schema,
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_REQUEST_TIMEOUT" });
  });

  it("propagates caller cancellation without retry", async () => {
    const controller = new AbortController();
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
          controller.abort();
        }),
    );
    await expect(
      client(fetchImplementation).requestJson({
        providerId: "test_provider",
        url: "https://example.invalid",
        signal: controller.signal,
        schema,
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_REQUEST_ABORTED" });
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["not-json", "PROVIDER_RESPONSE_INVALID_JSON"],
    ['{"wrong":true}', "PROVIDER_RESPONSE_SCHEMA_MISMATCH"],
  ])("rejects unsafe provider payloads", async (body, code) => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(response(body));
    await expect(
      client(fetchImplementation).requestJson({
        providerId: "test_provider",
        url: "https://example.invalid",
        schema,
      }),
    ).rejects.toMatchObject({ code });
  });

  it("rejects oversized bodies before parsing", async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response('{"ok":true}', 200, { "content-length": "100" }));
    await expect(
      client(fetchImplementation).requestJson({
        providerId: "test_provider",
        url: "https://example.invalid",
        schema,
        maxResponseBytes: 10,
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_RESPONSE_TOO_LARGE" });
  });

  it("serializes provider errors without request headers", () => {
    const error = new ProviderHttpError("TEST", "safe", {
      providerId: "test_provider",
      attempts: 1,
      retryable: false,
      rateLimited: false,
    });
    expect(JSON.stringify(error)).toBe(
      '{"name":"ProviderHttpError","code":"TEST","message":"safe","providerId":"test_provider","attempts":1,"retryable":false,"rateLimited":false}',
    );
  });
});
