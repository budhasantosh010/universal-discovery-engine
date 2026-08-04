import { setTimeout as delay } from "node:timers/promises";
import type { ExtractionConfiguration } from "../config/index.js";
import type { SafePublicConnector } from "../security/safe-connector.js";
import type {
  PublicUrlSafetyValidator,
  ValidatedPublicUrl,
} from "../security/url-safety-validator.js";
import { canonicalizePublicUrl, publicUrlHostname } from "../security/url-canonicalizer.js";
import { validatePageContentType } from "./content-type-validator.js";
import { ExtractionDomainScheduler } from "./domain-scheduler.js";
import { ExtractionError } from "./extraction-error.js";
import { RobotsClient, type RobotsDecision } from "./robots-client.js";

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface PublicHtmlFetchResult {
  requestedUrl: string;
  finalUrl: string;
  statusCode: number;
  contentType?: string;
  declaredContentLength?: number;
  downloadedBytes: number;
  redirectCount: number;
  attempts: number;
  durationMs: number;
  fetchedAt: string;
  body: Uint8Array;
  robotsDecision: RobotsDecision;
  warnings: string[];
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function retryAfterMilliseconds(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1_000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function accessFailure(statusCode: number): ExtractionError | undefined {
  if (statusCode === 401)
    return new ExtractionError("EXTRACTION_LOGIN_REQUIRED", "The page requires authentication.");
  if (statusCode === 403)
    return new ExtractionError("EXTRACTION_ACCESS_FORBIDDEN", "The public page denied access.");
  if (statusCode === 429)
    return new ExtractionError(
      "EXTRACTION_RATE_LIMITED",
      "The public page rate-limited extraction.",
      { retryable: true, statusCode },
    );
  if (statusCode >= 400)
    return new ExtractionError(
      "EXTRACTION_HTTP_ERROR",
      `The public page returned HTTP ${String(statusCode)}.`,
      { retryable: RETRYABLE_STATUSES.has(statusCode), statusCode },
    );
  return undefined;
}

function challengeFailure(bytes: Uint8Array): ExtractionError | undefined {
  const preview = new TextDecoder().decode(bytes.slice(0, 32_768)).toLowerCase();
  if (/captcha|verify you are human|cloudflare challenge|checking your browser/u.test(preview)) {
    return new ExtractionError(
      "EXTRACTION_CHALLENGE_DETECTED",
      "The page returned an anti-bot challenge.",
    );
  }
  if (/please enable javascript|javascript is required|requires javascript to run/u.test(preview)) {
    return new ExtractionError(
      "EXTRACTION_JAVASCRIPT_REQUIRED",
      "The page requires JavaScript rendering.",
    );
  }
  if (/sign in to continue|log in to continue|login required/u.test(preview)) {
    return new ExtractionError("EXTRACTION_LOGIN_REQUIRED", "The page requires authentication.");
  }
  if (
    /cookie consent|consent required/u.test(preview) &&
    preview
      .replace(/<[^>]+>/gu, " ")
      .replace(/\s+/gu, " ")
      .trim().length < 500
  ) {
    return new ExtractionError("MANUAL_REVIEW_REQUIRED", "The page exposed only a consent wall.");
  }
  return undefined;
}

export class PublicHttpFetcher {
  readonly #scheduler: ExtractionDomainScheduler;
  readonly #robots: RobotsClient;

  constructor(
    private readonly configuration: ExtractionConfiguration,
    private readonly validator: PublicUrlSafetyValidator,
    private readonly connector: SafePublicConnector,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.#scheduler = new ExtractionDomainScheduler(
      configuration.maximumConcurrency,
      configuration.maximumDomainConcurrency,
      configuration.minimumDomainDelayMs,
    );
    this.#robots = new RobotsClient(configuration.userAgent, configuration.robotsFailurePolicy);
  }

  async fetch(url: string, signal?: AbortSignal): Promise<PublicHtmlFetchResult> {
    const requestedUrl = canonicalizePublicUrl(url);
    const initial = await this.validator.validate(requestedUrl, signal);
    const warnings: string[] = [];
    let robotsDecision: RobotsDecision = "not_checked";
    if (this.configuration.respectRobots) {
      const robots = await this.#robots.decision(
        initial.url,
        async (robotsUrl, robotsSignal) => await this.#fetchRobots(robotsUrl, robotsSignal),
        signal,
      );
      robotsDecision = robots.decision;
      if (robots.warning !== undefined) warnings.push(robots.warning);
      if (robots.decision === "disallowed") {
        throw new ExtractionError(
          "ROBOTS_DISALLOWED",
          "robots.txt disallows this public-page request.",
        );
      }
    }

    let lastError: ExtractionError | undefined;
    const started = Date.now();
    for (let attempt = 1; attempt <= this.configuration.maximumAttempts; attempt += 1) {
      try {
        const result = await this.#requestWithRedirects(
          initial,
          signal,
          this.configuration.maximumHtmlBytes,
          false,
        );
        const failure = accessFailure(result.statusCode) ?? challengeFailure(result.body);
        if (failure !== undefined) throw failure;
        validatePageContentType(result.contentType, result.body);
        return {
          requestedUrl,
          finalUrl: result.finalUrl,
          statusCode: result.statusCode,
          ...(result.contentType === undefined ? {} : { contentType: result.contentType }),
          ...(result.declaredContentLength === undefined
            ? {}
            : { declaredContentLength: result.declaredContentLength }),
          downloadedBytes: result.body.byteLength,
          redirectCount: result.redirectCount,
          attempts: attempt,
          durationMs: Math.max(0, Date.now() - started),
          fetchedAt: this.now().toISOString(),
          body: result.body,
          robotsDecision,
          warnings,
        };
      } catch (error) {
        const extractionError =
          error instanceof ExtractionError
            ? error
            : new ExtractionError("EXTRACTION_HTTP_ERROR", "The public page request failed.", {
                retryable: true,
              });
        lastError = extractionError;
        if (!extractionError.details.retryable || attempt >= this.configuration.maximumAttempts)
          throw extractionError;
        const waitMs = Math.min(
          extractionError.details.retryAfterMs ?? 100 * attempt,
          this.configuration.timeoutMs,
        );
        try {
          await delay(waitMs, undefined, signal === undefined ? {} : { signal });
        } catch {
          throw new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled.");
        }
      }
    }
    throw (
      lastError ?? new ExtractionError("EXTRACTION_HTTP_ERROR", "The public page request failed.")
    );
  }

  async #fetchRobots(
    url: string,
    signal?: AbortSignal,
  ): Promise<{ statusCode: number; body: string }> {
    const validated = await this.validator.validate(url, signal);
    const result = await this.#requestWithRedirects(validated, signal, 262_144, true);
    const contentType = result.contentType?.split(";")[0]?.trim().toLowerCase();
    if (
      contentType !== undefined &&
      !["text/plain", "text/html", "application/octet-stream"].includes(contentType)
    ) {
      throw new ExtractionError(
        "EXTRACTION_CONTENT_TYPE_UNSUPPORTED",
        "robots.txt returned an unsupported content type.",
      );
    }
    return { statusCode: result.statusCode, body: new TextDecoder().decode(result.body) };
  }

  async #requestWithRedirects(
    initial: ValidatedPublicUrl,
    signal: AbortSignal | undefined,
    maximumBytes: number,
    robotsRequest: boolean,
  ): Promise<{
    statusCode: number;
    contentType?: string;
    declaredContentLength?: number;
    body: Uint8Array;
    finalUrl: string;
    redirectCount: number;
  }> {
    let current = initial;
    const visited = new Set<string>();
    let redirectCount = 0;
    for (;;) {
      if (visited.has(current.canonicalUrl)) {
        throw new ExtractionError("REDIRECT_LOOP_DETECTED", "The page entered a redirect loop.");
      }
      visited.add(current.canonicalUrl);
      const domain = publicUrlHostname(current.canonicalUrl);
      const response = await this.#scheduler.run(
        domain,
        signal,
        async () =>
          await this.connector.request({
            destination: current,
            timeoutMs: this.configuration.timeoutMs,
            maximumBytes,
            headers: {
              "User-Agent": this.configuration.userAgent,
              Accept: robotsRequest
                ? "text/plain,*/*;q=0.1"
                : "text/html,application/xhtml+xml;q=0.9,application/ld+json;q=0.8",
              "Accept-Language": "en,*;q=0.5",
              "Accept-Encoding": "gzip, br, deflate",
            },
            ...(signal === undefined ? {} : { signal }),
          }),
      );
      const contentType = headerValue(response.headers["content-type"])?.trim();
      const declared = Number(headerValue(response.headers["content-length"]) ?? "");
      if (REDIRECT_STATUSES.has(response.statusCode)) {
        if (redirectCount >= this.configuration.maximumRedirects) {
          throw new ExtractionError(
            "REDIRECT_LIMIT_EXCEEDED",
            "The page exceeded the redirect limit.",
          );
        }
        const location = headerValue(response.headers.location);
        if (location === undefined) {
          throw new ExtractionError(
            "EXTRACTION_HTTP_ERROR",
            "The redirect response omitted its target.",
          );
        }
        let target: string;
        try {
          target = new URL(location, current.canonicalUrl).toString();
        } catch {
          throw new ExtractionError("REDIRECT_TARGET_BLOCKED", "The redirect target is invalid.");
        }
        try {
          current = await this.validator.validate(target, signal);
        } catch (error) {
          if (error instanceof ExtractionError) {
            throw new ExtractionError(
              "REDIRECT_TARGET_BLOCKED",
              "The redirect target was blocked by public-network policy.",
            );
          }
          throw error;
        }
        redirectCount += 1;
        continue;
      }
      if (RETRYABLE_STATUSES.has(response.statusCode)) {
        const retryAfterMs = retryAfterMilliseconds(headerValue(response.headers["retry-after"]));
        throw new ExtractionError(
          response.statusCode === 429 ? "EXTRACTION_RATE_LIMITED" : "EXTRACTION_HTTP_ERROR",
          `The public page returned HTTP ${String(response.statusCode)}.`,
          {
            retryable: true,
            statusCode: response.statusCode,
            ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
          },
        );
      }
      return {
        statusCode: response.statusCode,
        ...(contentType === undefined ? {} : { contentType }),
        ...(Number.isFinite(declared) && declared >= 0 ? { declaredContentLength: declared } : {}),
        body: response.body,
        finalUrl: current.canonicalUrl,
        redirectCount,
      };
    }
  }
}
