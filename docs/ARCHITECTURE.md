# Architecture

## Purpose

The engine owns provider-independent discovery infrastructure, not buyer intelligence.

```text
DiscoveryRequestV1
→ request compiler
→ domain context and search plans
→ Provider Router
   ├── fixture_only
   │   └── fixture_search_provider
   └── live_search + LiveProviderPolicy
       ├── Hacker News
       │   ├── hacker_news_algolia
       │   └── bounded hacker_news_firebase enrichment
       ├── free broad-web ladder
       │   ├── searxng_search when configured
       │   ├── duckduckgo_html_search
       │   └── startpage_html_search
       └── paid broad-web strategy
           ├── tavily_search
           └── brave_web_search
→ bounded HTTP execution
→ normalization and canonical URL cleanup
→ cross-provider deduplication
→ deterministic useful-coverage evaluation
→ search_results.v2
→ live_provider_run_telemetry.v1
→ provider_policy_trace.v1
```

`search_results.v2` remains unchanged.

## Separate control planes

These concerns must not be collapsed into one enum:

```text
ProviderRuntimeMode
- fixture_only
- live_search

LiveProviderPolicy
- free_only
- balanced
- paid_deep
```

Fixture execution remains the normal default. A live policy is meaningful only in `live_search` mode.

## Policy semantics

### free_only

Only free, public, or self-hosted providers may execute. The router blocks paid providers before execution. Accidental paid selection raises `PAID_PROVIDER_BLOCKED_BY_POLICY`.

Broad-web order:

```text
SearXNG
→ coverage decision
→ DuckDuckGo HTML
→ merge/dedupe/coverage decision
→ Startpage HTML
→ final free coverage decision
```

A missing SearXNG URL is an unconfigured attempt, not an installation trigger.

### balanced

The complete free ladder runs first. Paid fallback uses the existing `tavily_first`, `brave_first`, or `fanout` strategy only when a deterministic coverage threshold fails. `provider_policy_trace.v1` records the failed thresholds and fallback reason.

### paid_deep

Paid providers may execute immediately or fan out according to the existing paid strategy. Request, query, credit, timeout, and concurrency budgets still apply.

## Useful coverage

Coverage is evaluated after result validation, normalization, URL cleanup, and deduplication. Metrics are:

- raw and accepted results;
- unique URLs;
- unique domains;
- duplicate ratio;
- deterministic relevant-result ratio.

Initial defaults are five accepted results, three unique domains, duplicate ratio at most 0.70, and relevant-result ratio at least 0.40. These are configuration, not universal truth.

## HTTP boundary

All providers reuse one HTTP client with:

- cancellation propagation;
- bounded timeout;
- at most two total attempts;
- retry only for connection failures, 429, and 500/502/503/504;
- response-byte enforcement before and after body read;
- JSON or HTML content-type validation;
- safe schema-drift and challenge classification;
- no retry for 400/401/403/404, challenge pages, parser mismatch, or invalid configuration;
- no response-body persistence.

HTML adapters use a tolerant DOM parser. Regex is limited to known redirect parameters, challenge markers, and cleanup.

## Artifacts

### search_results.v2

Provider-neutral normalized results, provider breakdown, cost summary, coverage, and warnings. Its schema is unchanged by C1-HF.

### live_provider_run_telemetry.v1

Timing, attempts, status, result counts, rate-limit state, request budgets, HN/free-provider request counts, Brave requests, and Tavily credits. New free-provider usage fields are additive and optional for backward compatibility.

### provider_policy_trace.v1

Ordered provider attempts, skipped providers, policy blocks, failures, accepted-result/domain/duplicate metrics, final decisions, and paid-fallback reasons.

### provider_health_report.v1

Doctor health states and safe checks. It is independent of discovery artifacts.

None of these artifacts stores keys, headers, raw HTML, full response bodies, environment values, cookies, or private data.

## Failure policy

Provider failure is isolated at query level. A failed query does not abort a run that succeeds through another plan. Run-level outcomes distinguish:

- successful coverage;
- successful but insufficient coverage;
- valid zero results;
- all free providers failed;
- all permitted live providers failed.

`FREE_SEARCH_ALL_PROVIDERS_FAILED` and `LIVE_DISCOVERY_ALL_PROVIDERS_FAILED` are run-level failures. Low coverage remains a valid artifact with explicit warnings.

## Boundaries

C1-HF retrieves search snippets and result metadata only. It does not install SearXNG, crawl pages, extract page bodies, automate a browser, bypass challenges, rotate proxies, harvest cookies, query Reddit/YouTube/GitHub/jobs, enrich contacts, send outreach, monitor sources, schedule runs, or recursively expand queries.
