import { setTimeout as delay } from "node:timers/promises";
import { ConcurrencyLimiter } from "../../http/concurrency-limiter.js";
import { ExtractionError } from "./extraction-error.js";

export class ExtractionDomainScheduler {
  readonly #global: ConcurrencyLimiter;
  readonly #domainLimiters = new Map<string, ConcurrencyLimiter>();
  readonly #lastStartedAt = new Map<string, number>();

  constructor(
    maximumConcurrency: number,
    private readonly maximumDomainConcurrency: number,
    private readonly minimumDomainDelayMs: number,
    private readonly now: () => number = Date.now,
  ) {
    this.#global = new ConcurrencyLimiter(maximumConcurrency);
  }

  async run<T>(
    domain: string,
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    const limiter =
      this.#domainLimiters.get(domain) ?? new ConcurrencyLimiter(this.maximumDomainConcurrency);
    this.#domainLimiters.set(domain, limiter);
    return await this.#global.run(
      async () =>
        await limiter.run(async () => {
          if (signal?.aborted) {
            throw new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled.");
          }
          const last = this.#lastStartedAt.get(domain);
          const waitMs =
            last === undefined ? 0 : Math.max(0, this.minimumDomainDelayMs - (this.now() - last));
          if (waitMs > 0) {
            try {
              await delay(waitMs, undefined, signal === undefined ? {} : { signal });
            } catch {
              throw new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled.");
            }
          }
          this.#lastStartedAt.set(domain, this.now());
          return await operation();
        }),
    );
  }
}
