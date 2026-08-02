# Live provider configuration

C1-H adds an explicit live-search layer while keeping fixture execution as the default.

## Secret files

Create a root `.env.local` that is never committed:

```text
DISCOVERY_TAVILY_API_KEY=
DISCOVERY_BRAVE_API_KEY=
```

HN Algolia and HN Firebase require no key. Do not create fictional HN key variables.

The repository ignores:

```text
.env
.env.local
.env.*.local
src/api keys/
outputs/live/
```

Explicit process environment values win over `.env.local`. Library/domain modules do not load environment files; the CLI and provider doctor load the root file once at startup.

## Full configuration

```text
DISCOVERY_PROVIDER_MODE=fixture_only
DISCOVERY_LIVE_PROVIDERS=hacker_news_algolia,hacker_news_firebase,tavily_search,brave_web_search

DISCOVERY_HTTP_TIMEOUT_MS=15000
DISCOVERY_HTTP_MAX_ATTEMPTS=2
DISCOVERY_HTTP_CONCURRENCY=3

DISCOVERY_LIVE_MAX_QUERIES=4
DISCOVERY_MAX_RESULTS_PER_PROVIDER=8

DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN=4
DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN=8
DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN=3
DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN=3

DISCOVERY_TAVILY_SEARCH_DEPTH=basic
DISCOVERY_BROAD_PROVIDER_STRATEGY=tavily_first
```

## Validation

- mode: `fixture_only` or `live_search`;
- providers: registered C1-H provider IDs only;
- timeout: positive and no more than 120000 ms;
- attempts: 1–3;
- concurrency: 1–5;
- query/provider budgets: positive bounded integers;
- Tavily depth: `basic` only;
- broad strategy: `tavily_first`, `brave_first`, or `fanout`;
- Tavily key required only when live Tavily is enabled;
- Brave key required only when live Brave is enabled.

Error messages name missing variables but never values.

## Modes

Fixture mode is automatic:

```bash
pnpm discover examples/video-editing.json
```

Live mode is explicit:

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --output outputs/live/video-editing.search-results.v2.json
```

The CLI converts the frozen request fields only for that execution:

```text
discoveryMode = balanced
providerPreference = paid_allowed
```

The source request file is not modified.

## Provider doctor

```bash
pnpm providers:doctor
pnpm providers:doctor -- --live
pnpm providers:doctor -- --live --consume-credit
```

The default does no network work. `--live` checks public HN endpoints and Tavily usage without a search request. Brave requires the additional `--consume-credit` flag and performs one count-1 web search.

## Live tests

```powershell
$env:RUN_LIVE_DISCOVERY_TESTS = "1"
pnpm test:live
```

Normal tests skip these calls. The opt-in suite minimizes requests and does not assert volatile titles.

## Retry policy

Retry only:

- network connection failures;
- HTTP 429;
- HTTP 500, 502, 503, 504.

Do not retry:

- HTTP 400, 401, 403, 404;
- invalid configuration;
- invalid JSON;
- provider schema mismatch;
- invalid Brave query.

Maximum C1-H attempts are three by validation and two by default. `Retry-After` is respected when present.

## Coverage and limitations

A live artifact describes exactly which providers and source zones ran. It also states that:

- only search snippets and public result metadata were retrieved;
- full pages were not crawled or deeply extracted;
- direct Reddit, LinkedIn, YouTube, job-board, maps, procurement, and review-platform adapters were not used;
- contacts and identity were not verified;
- configured providers are not universal web coverage.

## Cost accounting

Tavily basic search is configured and `include_usage` requests API-reported credit usage. Those credits populate V2 `paidCreditsUsed`.

Brave reports request usage rather than Tavily credits. Brave requests, HN requests, and every provider attempt remain in `live_provider_run_telemetry.v1`.

## Next milestone

C1-I may add selective public-page fetching and extraction behind a separate approved boundary. C1-H itself performs no crawling or deep extraction.
