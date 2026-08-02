export class ConcurrencyLimiter {
  readonly #maximum: number;
  #active = 0;
  readonly #queue: Array<() => void> = [];

  constructor(maximum: number) {
    if (!Number.isInteger(maximum) || maximum <= 0) {
      throw new Error("Concurrency maximum must be a positive integer.");
    }
    this.#maximum = maximum;
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#active >= this.#maximum) {
      await new Promise<void>((resolve) => this.#queue.push(resolve));
    }
    this.#active += 1;
    try {
      return await operation();
    } finally {
      this.#active -= 1;
      this.#queue.shift()?.();
    }
  }
}
