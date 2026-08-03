# Universal Discovery Engine engineering rules

Read before changing code:

1. `docs/ARCHITECTURE.md`
2. `docs/CONTRACT_COMPATIBILITY.md`
3. `docs/PROVIDER_ADAPTER_GUIDE.md`
4. `docs/LIVE_PROVIDER_CONFIGURATION.md`
5. `docs/C1_HF_FREE_SEARCH_BACKBONE.md`
6. `docs/FUTURE_MODULES.md`
7. `docs/FAILURES_AND_LIMITATIONS.md`

## Non-negotiable boundaries

- The engine is standalone and must not import Cluvvi.
- `search_results.v1` remains frozen; `search_results.v2` remains structurally unchanged.
- Fixture mode is the default. Ordinary tests must make zero network requests.
- Keep provider execution mode and live provider policy as separate types.
- `free_only` must hard-block paid providers before HTTP execution and raise `PAID_PROVIDER_BLOCKED_BY_POLICY` for accidental paid selection.
- `balanced` must execute the deterministic free ladder before paid fallback and record exactly why coverage was insufficient.
- `paid_deep` must remain explicit and bounded.
- The free broad-web order is SearXNG, DuckDuckGo HTML, Startpage HTML.
- A missing SearXNG URL is an honest unconfigured state; never install or launch SearXNG, Docker, WSL, or Linux services here.
- Detect CAPTCHA/challenge pages and schema drift. Never bypass challenges, rotate proxies, harvest cookies, or add anti-detection behavior.
- No crawler, browser automation, page-body extraction, article/PDF extraction, Reddit, YouTube, GitHub, jobs, social scraping, contact enrichment, outreach, monitoring, scheduling, or recursive expansion in C1-HF.
- Never load provider secrets inside domain modules. Load root `.env.local` once at an application composition root; explicit process environment wins.
- Never place keys, headers, tokens, raw HTML, response bodies, or environment values in logs, artifacts, diagnostics, screenshots, traces, or CLI arguments.
- Reuse the shared bounded HTTP client. Retry only network failures, 429, and 500/502/503/504, with at most two total attempts.
- Enforce response-size, timeout, cancellation, query, request, and credit budgets.
- Preserve provider/query/source-zone/search-method provenance.
- Use canonical URL normalization before cross-provider deduplication; remove only known tracking parameters.
- Provider health belongs in `provider_health_report.v1`; routing decisions belong in `provider_policy_trace.v1`; usage belongs in `live_provider_run_telemetry.v1`.
- Partial provider failure may continue with warnings. Run-level all-provider failure must not become a misleading empty success.
- Coverage reports must describe searched and unsearched zones without claiming complete web coverage.
- Downstream consumers must never depend on provider `raw` data.
