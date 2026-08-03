import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { ProviderHttpClient } from "../../http/index.js";
import type { LiveProviderBudget } from "../live-provider-budget.js";
import { parseStartpageHtml } from "./startpage-html-parser.js";

export class StartpageHtmlClient {
  constructor(
    private readonly http: ProviderHttpClient,
    private readonly budget: LiveProviderBudget,
    private readonly timeoutMs: number,
    private readonly maximumHtmlBytes: number,
  ) {}

  async search(plan: SearchExecutionPlanV1, signal?: AbortSignal) {
    const url = new URL("https://www.startpage.com/sp/search");
    url.searchParams.set("query", plan.query);
    const result = await this.http.requestText({
      providerId: "startpage_html_search",
      url: url.toString(),
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "Cluvvi-Discovery/1.0 (+provider-doctor compatible)",
      },
      ...(signal === undefined ? {} : { signal }),
      timeoutMs: this.timeoutMs,
      maxResponseBytes: this.maximumHtmlBytes,
      expectedContentTypes: ["text/html", "application/xhtml+xml"],
      beforeAttempt: () => this.budget.consume("startpage_html_search"),
    });
    return {
      items: parseStartpageHtml(result.data),
      attempts: result.attempts,
      statusCode: result.statusCode,
      rateLimited: result.rateLimited,
    };
  }
}
