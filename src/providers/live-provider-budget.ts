import type { LiveProviderConfiguration, LiveProviderId } from "../config/index.js";
import { ProviderError } from "./provider-error.js";

export class LiveProviderBudget {
  readonly #limits: Record<LiveProviderId, number>;
  readonly #used = new Map<LiveProviderId, number>();

  constructor(configuration: LiveProviderConfiguration) {
    this.#limits = {
      hacker_news_algolia: configuration.budgets.hackerNewsAlgoliaRequests,
      hacker_news_firebase: configuration.budgets.hackerNewsFirebaseItems,
      searxng_search: configuration.budgets.searxngRequests,
      duckduckgo_html_search: configuration.budgets.duckDuckGoRequests,
      startpage_html_search: configuration.budgets.startpageRequests,
      tavily_search: configuration.budgets.tavilyRequests,
      brave_web_search: configuration.budgets.braveRequests,
    };
  }

  consume(providerId: LiveProviderId, amount = 1): void {
    const used = this.#used.get(providerId) ?? 0;
    const next = used + amount;
    if (next > this.#limits[providerId]) {
      throw new ProviderError(
        "LIVE_PROVIDER_BUDGET_EXHAUSTED",
        `${providerId} reached its configured per-run request budget.`,
        providerId,
      );
    }
    this.#used.set(providerId, next);
  }

  used(providerId: LiveProviderId): number {
    return this.#used.get(providerId) ?? 0;
  }

  remaining(providerId: LiveProviderId): number {
    return Math.max(0, this.#limits[providerId] - this.used(providerId));
  }

  snapshot(): Record<LiveProviderId, { used: number; limit: number }> {
    return Object.fromEntries(
      Object.entries(this.#limits).map(([providerId, limit]) => [
        providerId,
        { used: this.used(providerId as LiveProviderId), limit },
      ]),
    ) as Record<LiveProviderId, { used: number; limit: number }>;
  }
}
