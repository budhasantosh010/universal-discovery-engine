# Universal Discovery Engine

A standalone discovery infrastructure project. It compiles structured discovery requests, loads composable domain packs, plans searches, routes plans through replaceable providers, normalizes and deduplicates results, audits coverage, and writes validated `search_results.v2` artifacts.

The safe default remains deterministic fixture execution. C1-H adds an explicit opt-in live search mode for Hacker News Algolia, bounded Hacker News Firebase item enrichment, Tavily basic search, and Brave Web Search.

## Runtime modes

```text
fixture_only
→ version-controlled fixture provider
→ no network calls
→ deterministic regression artifacts

live_search
→ HN Algolia + bounded Firebase enrichment
→ Tavily basic search
→ Brave web search
→ normalized and deduplicated search snippets
→ search_results.v2 + redacted provider telemetry sidecar
```

Fixture mode remains the default for normal CLI use, tests, builds, and downstream compatibility checks.

## What it does

- validates `discovery_request.v1` input;
- compiles deterministic subproblems and stable request IDs;
- merges reusable domain packs;
- plans source zones, methods, signals, queries, falsification, and stop policies;
- routes live plans according to source-zone capability and an explicit broad-provider strategy;
- enforces HTTP timeouts, limited retries, concurrency, per-run query budgets, and provider budgets;
- normalizes and deduplicates results across providers;
- preserves provider/query/source-zone/search-method provenance;
- returns honest coverage gaps and validated `search_results.v2`;
- writes separate redacted live-provider execution telemetry;
- runs across fixture industries without industry-specific runner branches.

## What it does not do

C1-H does not crawl pages, extract full page bodies, traverse HN comment trees, scrape source-specific sites, run SearXNG, call Tavily Extract/Crawl/Map/Research, use Brave Local/News/Answers, automate browsers, call an LLM, embed text, maintain a database, identify buyers, enrich contacts, send outreach, or import Cluvvi.

Live results are search snippets and public result metadata. They are not verified customers, verified contacts, or complete internet coverage.

## Install and verify

```bash
pnpm install
pnpm check
```

## Secret setup

Create a root `.env.local` from `.env.example`. Never commit it.

Required only when the corresponding live provider is enabled:

```text
DISCOVERY_TAVILY_API_KEY=
DISCOVERY_BRAVE_API_KEY=
```

Hacker News Algolia and Firebase require no API key. The repository ignores `.env`, `.env.local`, `.env.*.local`, `src/api keys/`, and `outputs/live/`.

See `docs/LIVE_PROVIDER_CONFIGURATION.md` for every setting and limit.

## Run fixture discovery

```bash
pnpm discover examples/video-editing.json
pnpm discover examples/video-editing.json --output outputs/video-editing.search-results.v2.json
```

The CLI validates input before execution and writes formatted JSON atomically.

## Run explicit live discovery

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --output outputs/live/video-editing.search-results.v2.json
```

Live execution writes:

```text
outputs/live/video-editing.search-results.v2.json
outputs/live/video-editing.provider-executions.v1.json
```

The sidecar contains provider timing, attempts, status, result counts, rate-limit state, budgets, and provider-specific usage. It never contains API keys, request headers, or authorization values.

## Provider doctor

Configuration-only; no paid search request:

```bash
pnpm providers:doctor
```

Public HN checks plus Tavily account-usage check; no Brave search request:

```bash
pnpm providers:doctor -- --live
```

Explicitly permit one result-limited Brave web request:

```bash
pnpm providers:doctor -- --live --consume-credit
```

Doctor output is restricted to provider, configured, reachable, status, latency, and a redacted safe error.

## Opt-in live tests

Normal `pnpm test` never performs live calls. To run the minimum-request live provider contract tests:

```powershell
$env:RUN_LIVE_DISCOVERY_TESTS = "1"
pnpm test:live
```

The live suite performs one HN Algolia query with at most one selected Firebase item enrichment, one Tavily basic search, and one Brave web search, each capped to three results.

## Routing and budgets

- HN-relevant community, comment, and developer-ecosystem plans route to HN Algolia.
- HN Firebase enriches only selected Algolia items; there is no recursive traversal.
- Broad web plans use `tavily_first`, `brave_first`, or `fanout`.
- Ordered strategies call the fallback provider only after failure or too few useful results.
- Fanout is intended only for explicitly capped comparison/deduplication runs.
- Unsupported zones become coverage gaps rather than silent substitutions.
- All budgets are hard per-run limits; no pagination or recursion is enabled in C1-H.

## Cost accounting

`search_results.v2.summary.paidCreditsUsed` retains its existing numeric meaning and records only API-reported Tavily credits. Brave request count, HN request count, and provider attempts remain in the live telemetry sidecar. A Brave request is never reinterpreted as a Tavily credit.

## Examples and benchmark

Fixture examples remain under `examples/`. `examples/video-editing-live.json` is a stable two-query proof request that naturally routes one developer-ecosystem query to HN and one company-web query to the configured broad-provider policy.

Run the deterministic architecture portability benchmark with:

```bash
pnpm benchmark
```

The benchmark measures fixture contract validity, expected recall and precision, deduplication, source-zone diversity, coverage disclosure, cross-industry execution, and stable ordering. It does not measure live internet quality.

The canonical fixture compatibility artifact remains:

```text
fixtures/video-editing.search-results.v2.json
```

## Contract boundary

`search_results.v1` remains frozen. This project produces the expanded, non-backward-compatible `search_results.v2` artifact. C1-H does not structurally change V2. Provider-specific HTTP telemetry remains in the separate `live_provider_run_telemetry.v1` sidecar. No V1-to-V2 adapter is implemented.
