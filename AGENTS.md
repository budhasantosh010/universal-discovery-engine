# Universal Discovery Engine engineering rules

Read before changing code:

1. `docs/ARCHITECTURE.md`
2. `docs/CONTRACT_COMPATIBILITY.md`
3. `docs/PROVIDER_ADAPTER_GUIDE.md`
4. `docs/LIVE_PROVIDER_CONFIGURATION.md`
5. `docs/FUTURE_MODULES.md`
6. `docs/FAILURES_AND_LIMITATIONS.md`

## Non-negotiable boundaries

- The engine is standalone and must not import Cluvvi.
- `search_results.v1` remains unchanged; this project emits `search_results.v2`.
- Fixture mode is the default and ordinary tests must remain network-independent.
- Live search must be explicitly selected and is limited in C1-H to HN Algolia, bounded HN Firebase item enrichment, Tavily basic search, and Brave web search.
- No crawler, scraper, browser automation, SearXNG, Reddit, YouTube, GitHub search, LinkedIn, Maps, job-board adapter, procurement adapter, PDF extraction, page-body extraction, thread traversal, Tavily Extract/Crawl/Map/Research, Brave Local/News/Answers, LLM, embeddings, database, contact enrichment, outreach, auth, billing, CRM, Docker, or remote Discovery API behavior.
- Never load provider secrets inside domain modules. Load root `.env.local` once at an application composition root; explicit process environment wins.
- Never place API keys, authorization headers, subscription tokens, or complete child environments in logs, artifacts, diagnostics, screenshots, or command arguments.
- Never silently substitute providers or discovery modes.
- Provider routing, timeouts, retries, concurrency, and cost/request budgets must be bounded and testable.
- Partial provider failure may continue with explicit warnings; all-provider failure must not become a misleading empty success.
- Fixture providers must use `.invalid` URLs and explicit fixture warnings.
- Downstream consumers must never depend on `raw`.
- Keep providers replaceable and business intelligence outside this project.
- Coverage reports must describe searched and unsearched zones without claiming universal web coverage.
- Ask whether the architecture is what a billion-dollar company CTO would approve: explicit contracts, deterministic behavior, isolated side effects, honest limitations, safe secrets, and testable extension points.
