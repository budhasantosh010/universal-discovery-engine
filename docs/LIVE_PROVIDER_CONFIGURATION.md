# Live provider configuration

C1-HF keeps fixture execution as the default and separates execution mode from live provider policy.

## Defaults

```text
DISCOVERY_PROVIDER_MODE=fixture_only
DISCOVERY_LIVE_PROVIDER_POLICY=free_only
```

Normal tests and CLI runs perform no network calls unless `live_search` is explicitly selected.

## Provider policy

```text
free_only
→ HN + SearXNG + DuckDuckGo + Startpage
→ Tavily and Brave blocked before execution

balanced
→ free ladder first
→ paid fallback only after useful-coverage failure

paid_deep
→ paid strategy may execute immediately
```

## Complete non-secret configuration

```text
DISCOVERY_LIVE_PROVIDERS=hacker_news_algolia,hacker_news_firebase,searxng_search,duckduckgo_html_search,startpage_html_search,tavily_search,brave_web_search

DISCOVERY_HTTP_TIMEOUT_MS=15000
DISCOVERY_HTTP_MAX_ATTEMPTS=2
DISCOVERY_HTTP_CONCURRENCY=3
DISCOVERY_LIVE_MAX_QUERIES=4
DISCOVERY_MAX_RESULTS_PER_PROVIDER=8

DISCOVERY_HN_ALGOLIA_MAX_REQUESTS_PER_RUN=4
DISCOVERY_HN_FIREBASE_MAX_ITEMS_PER_RUN=8

DISCOVERY_SEARXNG_URL=
DISCOVERY_SEARXNG_TIMEOUT_MS=15000
DISCOVERY_SEARXNG_MAX_REQUESTS_PER_RUN=4

DISCOVERY_DDG_ENABLED=true
DISCOVERY_DDG_TIMEOUT_MS=15000
DISCOVERY_DDG_MAX_REQUESTS_PER_RUN=3

DISCOVERY_STARTPAGE_ENABLED=true
DISCOVERY_STARTPAGE_TIMEOUT_MS=15000
DISCOVERY_STARTPAGE_MAX_REQUESTS_PER_RUN=3

DISCOVERY_FREE_SEARCH_MIN_RESULTS=5
DISCOVERY_FREE_SEARCH_MIN_UNIQUE_DOMAINS=3
DISCOVERY_FREE_SEARCH_MAX_DUPLICATE_RATIO=0.70
DISCOVERY_FREE_SEARCH_MIN_RELEVANT_RATIO=0.40
DISCOVERY_FREE_SEARCH_MAX_HTML_BYTES=2097152
DISCOVERY_FREE_SEARCH_MAX_JSON_BYTES=2097152

DISCOVERY_TAVILY_MAX_REQUESTS_PER_RUN=3
DISCOVERY_BRAVE_MAX_REQUESTS_PER_RUN=3
DISCOVERY_TAVILY_SEARCH_DEPTH=basic
DISCOVERY_BROAD_PROVIDER_STRATEGY=tavily_first
```

## Secrets

Paid keys belong only in ignored Project A `.env.local`:

```text
DISCOVERY_TAVILY_API_KEY=
DISCOVERY_BRAVE_API_KEY=
```

Free providers require no keys. Project B must never receive or forward these keys. Explicit process environment overrides `.env.local`; domain modules never load environment files.

## Validation

- policy must be `free_only`, `balanced`, or `paid_deep`;
- SearXNG URL must be absolute HTTP/HTTPS;
- timeout range is 1,000–60,000 ms;
- maximum attempts is 1–2;
- request budgets are positive bounded integers;
- coverage ratios are 0–1;
- result/domain thresholds are nonnegative;
- response limits are 65,536–10,485,760 bytes;
- Tavily depth is `basic`;
- paid keys are required only when the selected policy can execute the enabled paid provider.

Errors name variables and safe codes, never values.

## SearXNG boundary

`DISCOVERY_SEARXNG_URL` points to an existing instance. When absent, health is `unconfigured`, execution is skipped, and fallback continues. C1-HF does not install or launch SearXNG, Docker, WSL, or services.

## Doctor

```bash
pnpm providers:doctor
pnpm providers:doctor -- --live
pnpm providers:doctor -- --live --consume-credit
```

- default: registry/configuration/dependency checks, zero network;
- `--live`: HN and free-provider probes only, zero paid credits;
- `--consume-credit`: additionally permits one Tavily and one Brave bounded probe.

## CLI

```bash
pnpm discover <request.json> \
  --provider-mode live_search \
  --provider-policy free_only \
  --output outputs/live/result.search-results.v2.json
```

The source request file is never modified. The live execution compiles policy-compatible frozen request fields in memory.

## Live tests

```powershell
$env:RUN_LIVE_FREE_PROVIDER_TESTS = "1"
pnpm test:live:free
```

SearXNG is skipped when unconfigured. DuckDuckGo and Startpage may report recognized challenge or schema-drift health states instead of pretending success.
