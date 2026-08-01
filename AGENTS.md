# Universal Discovery Engine engineering rules

Read before changing code:

1. `docs/ARCHITECTURE.md`
2. `docs/CONTRACT_COMPATIBILITY.md`
3. `docs/PROVIDER_ADAPTER_GUIDE.md`
4. `docs/FUTURE_MODULES.md`
5. `docs/FAILURES_AND_LIMITATIONS.md`

## Non-negotiable boundaries

- The engine is standalone and must not import Cluvvi.
- `search_results.v1` remains unchanged; this project emits `search_results.v2`.
- No live provider, network request, crawler, scraper, browser automation, LLM, embeddings, database, enrichment, scoring, outreach, auth, billing, or CRM behavior.
- Fixture providers must use `.invalid` URLs and explicit fixture warnings.
- Never silently substitute providers or discovery modes.
- Downstream consumers must never depend on `raw`.
- Keep providers replaceable and business intelligence outside this project.
- Ask whether the architecture is what a billion-dollar company CTO would approve: explicit contracts, deterministic behavior, isolated side effects, honest limitations, and testable extension points.
