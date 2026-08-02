# Architecture

## Purpose

The engine owns discovery infrastructure, not buyer intelligence.

```text
DiscoveryRequestV1
→ request compiler
→ merged domain context
→ available source zones
→ structured search plans
→ provider router
   ├── fixture_search_provider (default/offline)
   └── live_search (explicit)
       ├── hacker_news_algolia
       │   └── hacker_news_firebase item enrichment
       ├── tavily_search
       └── brave_web_search
→ bounded HTTP execution and safe telemetry
→ normalization
→ cross-provider deterministic dedupe
→ coverage audit
→ SearchResultsArtifactV2
→ optional LiveProviderRunTelemetryV1 sidecar
```

## Runtime composition

Environment loading occurs once at the CLI or provider-doctor composition root. Domain, planning, normalization, dedupe, and contract modules never read `.env.local`.

`fixture_only` creates the original deterministic fixture context. `live_search` creates one shared HTTP client, concurrency limiter, per-run budget, provider execution store, and registry of explicitly enabled providers.

The CLI default is `fixture_only`. Live execution requires `--provider-mode live_search` and validated live configuration.

## Provider routing

Routing is policy-driven rather than unconditional fanout:

- HN-relevant community, deep-comment, and developer-ecosystem plans route to HN Algolia.
- HN Firebase is a supporting item client, not a broad keyword-search provider.
- Broad plans route according to `tavily_first`, `brave_first`, or `fanout`.
- Ordered strategies stop after a successful provider returns the minimum useful result count.
- Unsupported zones are preserved as coverage gaps.

## HTTP boundary

All live providers share one HTTP layer with:

- built-in `fetch`;
- caller cancellation propagation;
- per-attempt `AbortController` timeout;
- response-size guard;
- JSON and provider-schema validation;
- retries only for network failures, HTTP 429, 500, 502, 503, and 504;
- no retry for 400, 401, 403, 404, invalid configuration, or schema mismatch;
- `Retry-After` support;
- deterministic injectable delays and clocks for tests;
- concurrency limited to the configured maximum.

## Secrets and telemetry

Secrets are used only to construct in-memory provider headers. They are not serialized.

`search_results.v2` remains provider-neutral. The separate `live_provider_run_telemetry.v1` sidecar contains:

- provider/query IDs;
- operation type;
- started/completed timestamps and duration;
- attempts and safe status code;
- result counts;
- rate-limit state;
- API-reported Tavily credits;
- Brave and HN request counts;
- provider budget snapshots;
- redacted warnings.

It never contains request headers, API keys, bearer values, subscription tokens, raw environment values, or full authentication responses.

## Cost semantics

The frozen V2 numeric `paidCreditsUsed` field records actual Tavily credits returned by the Tavily API. Brave request usage cannot be represented accurately in that field, so it remains in the sidecar and an artifact warning documents the limitation. No structural V2 change is introduced.

## Failure policy

A provider failure is isolated and recorded. If at least one selected live provider succeeds, the artifact may continue with partial-coverage warnings. A successful zero-result response is not a provider failure. If every attempted live provider fails—or no configured provider can execute any plan—the run fails with `LIVE_DISCOVERY_ALL_PROVIDERS_FAILED`.

Firebase enrichment failure preserves the original Algolia result and records a warning.

## Boundaries

The engine owns request contracts, domain packs, source zones, search methods, provider interfaces, fixture/live search execution, normalization, dedupe, coverage, CLI, doctor, examples, and architecture portability benchmarks.

It does not own crawling, full-page extraction, source-specific scraping, buyer scoring, identity, contact enrichment, outreach, CRM behavior, Cluvvi UI, or Buyer Maps.

## Design principles

- External inputs and serialized artifacts use runtime validation.
- Internal objects use strict TypeScript types.
- Domain behavior comes from packs, not industry-specific runner branches.
- Providers are replaceable pipes selected by declared capability and policy.
- Clocks, HTTP fetch, retry delay, and IDs are injectable for deterministic tests.
- Coverage reports describe searched and skipped zones, never pretend global completeness.
- `raw` is optional provider provenance and no downstream contract depends on it.
