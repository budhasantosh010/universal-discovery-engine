import { setTimeout as delayTimer } from "node:timers/promises";
import { ConcurrencyLimiter } from "./concurrency-limiter.js";
import { ProviderHttpError } from "./provider-http-error.js";

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const DEFAULT_MAX_RESPONSE_BYTES = 1_000_000;

export interface RuntimeSchema<T> {
  parse(value: unknown): T;
}

interface ProviderHttpRequestBase {
  providerId: string;
  url: string;
  method?: "GET" | "POST";
  headers?: Readonly<Record<string, string>>;
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxResponseBytes?: number;
  expectedContentTypes?: readonly string[];
  beforeAttempt?: (attempt: number) => void | Promise<void>;
  observeResponseHeaders?: (input: { statusCode: number; headers: Headers }) => void;
}

export interface ProviderHttpRequest<T> extends ProviderHttpRequestBase {
  schema: RuntimeSchema<T>;
}

export type ProviderHttpTextRequest = ProviderHttpRequestBase;

export interface ProviderHttpResponse<T> {
  data: T;
  statusCode: number;
  attempts: number;
  durationMs: number;
  rateLimited: boolean;
  contentType?: string;
}

export interface ProviderHttpClientOptions {
  timeoutMs: number;
  maxAttempts: number;
  concurrency: number;
  fetchImplementation?: typeof fetch;
  delay?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}

interface ResponseBytes {
  bytes: Uint8Array;
  statusCode: number;
  contentType?: string;
}

function retryAfterMilliseconds(value: string | null, now: number): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

function safeResponsePreview(bytes: Uint8Array): string | undefined {
  const decoded = new TextDecoder().decode(bytes.slice(0, 512));
  let withoutControlCharacters = "";
  for (const character of decoded) {
    const code = character.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) {
      withoutControlCharacters += character;
    }
  }
  const safe = withoutControlCharacters
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return safe.length === 0 ? undefined : safe;
}

function contentTypeMatches(actual: string | undefined, expected: readonly string[]): boolean {
  if (actual === undefined) return false;
  const normalized = actual.toLowerCase();
  return expected.some((entry) => normalized.includes(entry.toLowerCase()));
}

export class ProviderHttpClient {
  readonly #timeoutMs: number;
  readonly #maxAttempts: number;
  readonly #fetch: typeof fetch;
  readonly #delay: (milliseconds: number) => Promise<void>;
  readonly #now: () => number;
  readonly #limiter: ConcurrencyLimiter;

  constructor(options: ProviderHttpClientOptions) {
    this.#timeoutMs = options.timeoutMs;
    this.#maxAttempts = options.maxAttempts;
    this.#fetch = options.fetchImplementation ?? fetch;
    this.#delay = options.delay ?? ((milliseconds) => delayTimer(milliseconds));
    this.#now = options.now ?? Date.now;
    this.#limiter = new ConcurrencyLimiter(options.concurrency);
  }

  async requestJson<T>(input: ProviderHttpRequest<T>): Promise<ProviderHttpResponse<T>> {
    return await this.#request(input, (response) => {
      let untrusted: unknown;
      try {
        untrusted = JSON.parse(new TextDecoder().decode(response.bytes)) as unknown;
      } catch {
        const preview = safeResponsePreview(response.bytes);
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_INVALID_JSON",
          `${input.providerId} returned invalid JSON.`,
          {
            providerId: input.providerId,
            attempts: 1,
            retryable: false,
            rateLimited: false,
            statusCode: response.statusCode,
            ...(response.contentType === undefined ? {} : { contentType: response.contentType }),
            ...(preview === undefined ? {} : { safePreview: preview }),
          },
        );
      }
      try {
        return input.schema.parse(untrusted);
      } catch {
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_SCHEMA_MISMATCH",
          `${input.providerId} returned an unexpected response shape.`,
          {
            providerId: input.providerId,
            attempts: 1,
            retryable: false,
            rateLimited: false,
            statusCode: response.statusCode,
            ...(response.contentType === undefined ? {} : { contentType: response.contentType }),
          },
        );
      }
    });
  }

  async requestText(input: ProviderHttpTextRequest): Promise<ProviderHttpResponse<string>> {
    return await this.#request(input, (response) => new TextDecoder().decode(response.bytes));
  }

  async #request<T>(
    input: ProviderHttpRequestBase,
    parse: (response: ResponseBytes) => T,
  ): Promise<ProviderHttpResponse<T>> {
    const startedAt = this.#now();
    let rateLimited = false;
    let lastError: ProviderHttpError | undefined;

    for (let attempt = 1; attempt <= this.#maxAttempts; attempt += 1) {
      await input.beforeAttempt?.(attempt);
      try {
        const response = await this.#limiter.run(() => this.#attempt(input, attempt));
        const data = parse(response);
        return {
          data,
          statusCode: response.statusCode,
          attempts: attempt,
          durationMs: Math.max(0, this.#now() - startedAt),
          rateLimited,
          ...(response.contentType === undefined ? {} : { contentType: response.contentType }),
        };
      } catch (error) {
        const providerError =
          error instanceof ProviderHttpError
            ? new ProviderHttpError(error.code, error.message, {
                ...error.details,
                attempts: Math.max(attempt, error.details.attempts),
              })
            : new ProviderHttpError(
                "PROVIDER_NETWORK_FAILURE",
                `The ${input.providerId} request could not be completed.`,
                {
                  providerId: input.providerId,
                  attempts: attempt,
                  retryable: true,
                  rateLimited: false,
                },
              );
        lastError = providerError;
        rateLimited ||= providerError.details.rateLimited;
        if (!providerError.details.retryable || attempt >= this.#maxAttempts) throw providerError;
        await this.#delay(providerError.details.retryAfterMs ?? 100 * attempt);
      }
    }

    throw (
      lastError ??
      new ProviderHttpError("PROVIDER_NETWORK_FAILURE", "Provider request failed.", {
        providerId: input.providerId,
        attempts: this.#maxAttempts,
        retryable: false,
        rateLimited,
      })
    );
  }

  async #attempt(input: ProviderHttpRequestBase, attempt: number): Promise<ResponseBytes> {
    const controller = new AbortController();
    const timeoutState = { timedOut: false };
    const timeout = setTimeout(() => {
      timeoutState.timedOut = true;
      controller.abort();
    }, input.timeoutMs ?? this.#timeoutMs);
    const onAbort = () => controller.abort();
    input.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await this.#fetch(input.url, {
        method: input.method ?? "GET",
        ...(input.headers === undefined ? {} : { headers: input.headers }),
        ...(input.body === undefined ? {} : { body: input.body }),
        signal: controller.signal,
      });
      input.observeResponseHeaders?.({ statusCode: response.status, headers: response.headers });
      const retryable = RETRYABLE_STATUS.has(response.status);
      if (!response.ok) {
        const retryAfterMs = retryable
          ? retryAfterMilliseconds(response.headers.get("retry-after"), this.#now())
          : undefined;
        throw new ProviderHttpError(
          response.status === 429 ? "PROVIDER_RATE_LIMITED" : "PROVIDER_HTTP_STATUS",
          `${input.providerId} returned HTTP ${String(response.status)}.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable,
            rateLimited: response.status === 429,
            statusCode: response.status,
            ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
          },
        );
      }

      const contentType = response.headers.get("content-type")?.trim() || undefined;
      if (
        input.expectedContentTypes !== undefined &&
        !contentTypeMatches(contentType, input.expectedContentTypes)
      ) {
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_CONTENT_TYPE_INVALID",
          `${input.providerId} returned an unexpected content type.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: false,
            rateLimited: false,
            statusCode: response.status,
            ...(contentType === undefined ? {} : { contentType }),
          },
        );
      }

      const declaredLength = Number(response.headers.get("content-length") ?? "0");
      const maximumBytes = input.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
      if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_TOO_LARGE",
          `${input.providerId} returned a response larger than the configured limit.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: false,
            rateLimited: false,
            statusCode: response.status,
            ...(contentType === undefined ? {} : { contentType }),
          },
        );
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > maximumBytes) {
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_TOO_LARGE",
          `${input.providerId} returned a response larger than the configured limit.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: false,
            rateLimited: false,
            statusCode: response.status,
            ...(contentType === undefined ? {} : { contentType }),
          },
        );
      }
      return {
        bytes,
        statusCode: response.status,
        ...(contentType === undefined ? {} : { contentType }),
      };
    } catch (error) {
      if (error instanceof ProviderHttpError) throw error;
      if (input.signal?.aborted) {
        throw new ProviderHttpError(
          "PROVIDER_REQUEST_ABORTED",
          `${input.providerId} was cancelled.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: false,
            rateLimited: false,
          },
        );
      }
      if (timeoutState.timedOut) {
        throw new ProviderHttpError(
          "PROVIDER_REQUEST_TIMEOUT",
          `${input.providerId} exceeded the configured timeout.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: true,
            rateLimited: false,
          },
        );
      }
      throw new ProviderHttpError(
        "PROVIDER_NETWORK_FAILURE",
        `${input.providerId} request failed before a response was received.`,
        {
          providerId: input.providerId,
          attempts: attempt,
          retryable: true,
          rateLimited: false,
        },
      );
    } finally {
      clearTimeout(timeout);
      input.signal?.removeEventListener("abort", onAbort);
    }
  }
}
