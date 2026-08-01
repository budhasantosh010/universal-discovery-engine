# Universal Discovery Engine

A standalone, fixture-only discovery infrastructure project. It compiles structured discovery requests, loads composable domain packs, plans searches, routes plans through replaceable providers, normalizes and deduplicates results, audits coverage, and writes validated `search_results.v2` artifacts.

## What it does

- validates `discovery_request.v1` input;
- compiles deterministic subproblems and stable request IDs;
- merges reusable domain packs;
- plans source zones, methods, signals, queries, falsification, and stop policies;
- executes fixture providers only;
- normalizes and deduplicates results;
- returns honest coverage gaps and `search_results.v2`;
- runs across seven fixture industries without industry-specific runner branches.

## What it does not do

It does not call the internet, crawl, scrape, automate browsers, call an LLM, embed text, maintain a database, identify buyers, enrich contacts, send outreach, or import Cluvvi.

## Install and verify

```bash
pnpm install
pnpm check
```

## Run fixture discovery

```bash
pnpm discover examples/video-editing.json
pnpm discover examples/video-editing.json --output outputs/video-editing.search-results.v2.json
```

The CLI validates the input before execution and writes formatted JSON atomically. Outputs go to `outputs/` unless `--output` is provided.

## Examples and benchmark

Seven meaningfully different fixture requests are available under `examples/`:

```text
video-editing
saas-sales
construction-delays
agriculture-irrigation
government-procurement
real-estate-land
bio-lab-software
```

Run the deterministic architecture portability benchmark with:

```bash
pnpm benchmark
```

The benchmark measures contract validity, expected fixture recall and precision, deduplication, source-zone diversity, coverage disclosure, cross-industry execution, and stable ordering. It does not measure live internet performance.

The canonical later compatibility fixture is:

```text
fixtures/video-editing.search-results.v2.json
```

## Provider extension

Future providers implement `DiscoveryProvider` and declare capabilities. Provider selection never silently changes the requested preference. See `docs/PROVIDER_ADAPTER_GUIDE.md`.

## Contract boundary

`search_results.v1` remains the earlier frozen basic Cluvvi bridge. This project produces the expanded, non-backward-compatible `search_results.v2` universal discovery-run artifact. No V1-to-V2 adapter is implemented; only a future adapter boundary is reserved.
