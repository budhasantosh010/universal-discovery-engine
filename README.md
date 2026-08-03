# Universal Discovery Engine

Provider-independent discovery infrastructure that compiles `discovery_request.v1`, plans searches, routes replaceable providers, normalizes and deduplicates results, reports coverage honestly, and writes validated `search_results.v2` artifacts.

Fixture execution remains the default. C1-HF adds explicit live-provider policies and a free broad-web ladder:

```text
SearXNG when configured
→ DuckDuckGo HTML
→ Startpage HTML
→ honest incomplete coverage
```

## Independent modes

```text
Provider execution mode
- fixture_only
- live_search

Live provider policy
- free_only
- balanced
- paid_deep
```

`free_only` hard-blocks Tavily and Brave before provider execution. `balanced` runs the full free ladder first and calls the existing paid strategy only when deterministic coverage thresholds fail. `paid_deep` permits immediate paid execution while retaining budgets and telemetry.

## Providers

- `fixture_search_provider`
- `hacker_news_algolia`
- `hacker_news_firebase`
- `searxng_search`
- `duckduckgo_html_search`
- `startpage_html_search`
- `tavily_search`
- `brave_web_search`

SearXNG requires an already-running configured instance. This repository does not install Docker, WSL, Linux services, or SearXNG. DuckDuckGo and Startpage are HTML search adapters with bounded response sizes, challenge detection, schema-drift diagnosis, and no bypass behavior.

## Install and verify

```bash
pnpm install
pnpm check
```

Normal tests never make network requests.

## Configuration

Copy `.env.example` to ignored `.env.local`. Free providers require no secrets. Paid keys remain optional unless the selected policy permits and enables their providers.

Important settings:

```text
DISCOVERY_PROVIDER_MODE=fixture_only
DISCOVERY_LIVE_PROVIDER_POLICY=free_only
DISCOVERY_SEARXNG_URL=
DISCOVERY_DDG_ENABLED=true
DISCOVERY_STARTPAGE_ENABLED=true
DISCOVERY_FREE_SEARCH_MIN_RESULTS=5
DISCOVERY_FREE_SEARCH_MIN_UNIQUE_DOMAINS=3
DISCOVERY_FREE_SEARCH_MAX_DUPLICATE_RATIO=0.70
DISCOVERY_FREE_SEARCH_MIN_RELEVANT_RATIO=0.40
```

See `docs/LIVE_PROVIDER_CONFIGURATION.md`.

## Commands

Fixture:

```bash
pnpm discover examples/video-editing.json
```

Free only:

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --provider-policy free_only \
  --output outputs/live/free-only.search-results.v2.json
```

Balanced:

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --provider-policy balanced \
  --output outputs/live/balanced.search-results.v2.json
```

Paid deep:

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --provider-policy paid_deep \
  --output outputs/live/paid-deep.search-results.v2.json
```

Live execution writes three exchange artifacts:

```text
search_results.v2
live_provider_run_telemetry.v1
provider_policy_trace.v1
```

The policy trace records ordered attempts, skips, failures, coverage metrics, policy blocks, and paid-fallback reasons. It never stores keys, headers, raw HTML, full response bodies, or environment values.

## Provider Doctor V2

Configuration only; zero network requests:

```bash
pnpm providers:doctor
```

Bounded free probes only:

```bash
pnpm providers:doctor -- --live
```

Explicit paid probes:

```bash
pnpm providers:doctor -- --live --consume-credit
```

The doctor writes `provider_health_report.v1` and prints only provider ID, configured state, health state, latency, safe error, and suggested fix.

## Live tests

Paid-provider contracts:

```powershell
$env:RUN_LIVE_DISCOVERY_TESTS = "1"
pnpm test:live
```

Free-provider contracts:

```powershell
$env:RUN_LIVE_FREE_PROVIDER_TESTS = "1"
pnpm test:live:free
```

A missing SearXNG URL skips only its live probe with an explicit reason. DuckDuckGo and Startpage live tests accept either valid normalized results or a recognized challenge/schema-drift diagnosis.

## Coverage and fallback

Coverage is evaluated after normalization, malformed-result removal, URL normalization, and deduplication. Initial configurable thresholds are:

- at least 5 accepted results;
- at least 3 unique domains;
- duplicate ratio no greater than 0.70;
- relevant-result ratio at least 0.40.

These are operating defaults, not universal truth. Successful low coverage remains an honest `search_results.v2` result with warnings. All-provider failure is distinct from valid zero results.

## Security and scope

The engine loads secrets only from Project A's ignored `.env.local` or explicit process environment. Keys never enter CLI arguments, requests, telemetry, traces, logs, screenshots, or committed files.

C1-HF performs search-result retrieval only. It does not crawl pages, extract page bodies, solve CAPTCHAs, rotate proxies, harvest cookies, query Reddit/YouTube/GitHub/jobs, enrich contacts, send outreach, monitor sources, schedule runs, or recursively expand queries.

`search_results.v2` is unchanged. Provider health is stored in `provider_health_report.v1`; routing decisions are stored in `provider_policy_trace.v1`; HTTP usage stays in `live_provider_run_telemetry.v1`.
