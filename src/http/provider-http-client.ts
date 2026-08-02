import { setTimeout as delayTimer } from "node:timers/promises";
import { ConcurrencyLimiter } from "./concurrency-limiter.js";
import { ProviderHttpError } from "./provider-http-error.js";

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const DEFAULT_MAX_RESPONSE_BYTES = 1_000_000;

export interface RuntimeSchema<T> {
  parse(value: unknown): T;
}

export interface ProviderHttpResponse<T> {
  data: T;
  statusCode: number;
  attempts: number;
  durationMs: number;
  rateLimited: boolean;
}

export interface ProviderHttpRequest<T> {
  providerId: string;
  url: string;
  method?: "GET" | "POST";
  headers?: Readonly<Record<string, string>>;
  body?: string;
  signal?: AbortSignal;
  schema: RuntimeSchema<T>;
  maxResponseBytes?: number;
  beforeAttempt?: (attempt: number) => void | Promise<void>;
}

export interface ProviderHttpClientOptions {
  timeoutMs: number;
  maxAttempts: number;
  concurrency: number;
  fetchImplementation?: typeof fetch;
  delay?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}

function retryAfterMilliseconds(value: string | null, now: number): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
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
    const startedAt = this.#now();
    let rateLimited = false;
    let lastError: ProviderHttpError | undefined;

    for (let attempt = 1; attempt <= this.#maxAttempts; attempt += 1) {
      await input.beforeAttempt?.(attempt);
      try {
        const response = await this.#limiter.run(() => this.#attempt(input, attempt));
        return {
          ...response,
          attempts: attempt,
          durationMs: Math.max(0, this.#now() - startedAt),
          rateLimited,
        };
      } catch (error) {
        const providerError =
          error instanceof ProviderHttpError
            ? error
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

  async #attempt<T>(
    input: ProviderHttpRequest<T>,
    attempt: number,
  ): Promise<Omit<ProviderHttpResponse<T>, "attempts" | "durationMs" | "rateLimited">> {
    const controller = new AbortController();
    const timeoutState = { timedOut: false };
    const timeout = setTimeout(() => {
      timeoutState.timedOut = true;
      controller.abort();
    }, this.#timeoutMs);
    const onAbort = () => controller.abort();
    input.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await this.#fetch(input.url, {
        method: input.method ?? "GET",
        ...(input.headers === undefined ? {} : { headers: input.headers }),
        ...(input.body === undefined ? {} : { body: input.body }),
        signal: controller.signal,
      });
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
          },
        );
      }
      const bytes = await response.arrayBuffer();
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
          },
        );
      }

      let untrusted: unknown;
      try {
        untrusted = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      } catch {
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_INVALID_JSON",
          `${input.providerId} returned invalid JSON.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: false,
            rateLimited: false,
            statusCode: response.status,
          },
        );
      }
      try {
        return { data: input.schema.parse(untrusted), statusCode: response.status };
      } catch {
        throw new ProviderHttpError(
          "PROVIDER_RESPONSE_SCHEMA_MISMATCH",
          `${input.providerId} returned an unexpected response shape.`,
          {
            providerId: input.providerId,
            attempts: attempt,
            retryable: false,
            rateLimited: false,
            statusCode: response.status,
          },
        );
      }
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
