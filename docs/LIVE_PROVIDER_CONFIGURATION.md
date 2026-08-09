# Live provider configuration

C1-HF keeps fixture execution as the default and separates execution mode from live provider policy.

## Defaults

```text
DISCOVERY_PROVIDER_MODE=fixture_only
DISCOVERY_LIVE_PROVIDER_POLICY=free_only
```

Normal tests and CLI runs perform no network calls unless `live_search` is explicitly selected.

## C1-J.2 Reddit keyless community mode

Reddit community retrieval is controlled by the existing source-adapter switch, not by a separate provider mode:

```text
DISCOVERY_SOURCE_ADAPTER_MODE=selected_sources
DISCOVERY_SOURCE_FAMILIES=community
DISCOVERY_REDDIT_DEPTH=quick|default|deep
```

The family uses public RSS/Atom, server-rendered Shreddit listing/comment partials when available, and bounded Arctic Shift score backfill. It uses zero Reddit OAuth tokens, zero login/cookie state, zero paid Reddit requests, and never bypasses challenge pages. Challenge, rate-limit, timeout, schema-drift, and network failures are recorded as safe route outcomes; usable evidence from another keyless route remains valid.

See `.env.example` for the complete bounded Reddit configuration and `docs/C1_J2_REDDIT_KEYLESS_COMMUNITY_INTELLIGENCE.md` for contracts and scope.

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

## Extraction configuration

Extraction is a separate control plane and defaults to disabled:

```text
DISCOVERY_EXTRACTION_MODE=none
DISCOVERY_EXTRACTION_MAX_URLS=8
DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY=3
DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN=2
DISCOVERY_EXTRACTION_MIN_PRIORITY=0.45
DISCOVERY_EXTRACTION_TIMEOUT_MS=15000
DISCOVERY_EXTRACTION_MAX_ATTEMPTS=2
DISCOVERY_EXTRACTION_MAX_CONCURRENCY=3
DISCOVERY_EXTRACTION_MAX_DOMAIN_CONCURRENCY=1
DISCOVERY_EXTRACTION_MIN_DOMAIN_DELAY_MS=500
DISCOVERY_EXTRACTION_MAX_REDIRECTS=5
DISCOVERY_EXTRACTION_MAX_HTML_BYTES=3145728
DISCOVERY_EXTRACTION_MAX_TEXT_CHARACTERS=50000
DISCOVERY_EXTRACTION_MIN_USEFUL_CHARACTERS=200
DISCOVERY_EXTRACTION_RESPECT_ROBOTS=true
DISCOVERY_EXTRACTION_ROBOTS_FAILURE_POLICY=allow_with_warning
DISCOVERY_EXTRACTION_USER_AGENT=UniversalDiscoveryEngine/1.0
```

Validation rejects unknown modes/policies, invalid limits, per-query or per-domain caps above the total cap, priority outside 0–1, timeout outside 1–60 seconds, attempts outside 1–3, concurrency outside 1–5, domain concurrency above global concurrency, redirects above 10, HTML outside 64 KB–10 MB, text outside 1,000–200,000 characters, and minimum useful text at or above the text cap.

The extraction user agent is public non-secret configuration. No setting can allow localhost, private networks, cloud metadata, automatic redirects, cookies, authorization, browser rendering, or disabled SSRF validation.

CLI override:

```bash
pnpm discover <request.json> \
  --provider-mode live_search \
  --provider-policy free_only \
  --extraction-mode selected_public_pages \
  --max-extractions 8 \
  --output outputs/live/search-results.v2.json
```

Live extraction proof:

```powershell
$env:RUN_LIVE_EXTRACTION_TESTS = "1"
pnpm test:live:extraction
```

See `docs/C1_I_FRONTIER_AND_BASIC_EXTRACTION.md` for frontier scoring, DNS pinning, redirect and robots behavior, parser limits, and companion artifact contracts.

## Structured-content configuration

Structured parsing is separate from search and basic extraction and remains disabled by default:

```text
DISCOVERY_STRUCTURED_CONTENT_MODE=none
DISCOVERY_STRUCTURED_MAX_RESOURCES=8
DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES=4
DISCOVERY_DOCUMENT_MAX_BYTES=20971520
DISCOVERY_DOCUMENT_PARSE_TIMEOUT_MS=30000
DISCOVERY_DOCUMENT_WORKER_MAX_ATTEMPTS=1
DISCOVERY_MARKDOWN_MAX_CHARACTERS=250000
DISCOVERY_SECTIONS_MAX_PER_RESOURCE=2000
DISCOVERY_TABLES_MAX_PER_RESOURCE=100
DISCOVERY_LINKS_MAX_PER_RESOURCE=5000
DISCOVERY_FOOTNOTES_MAX_PER_RESOURCE=1000
DISCOVERY_ASSETS_MAX_PER_RESOURCE=1000
DISCOVERY_TABLE_MAX_ROWS=2000
DISCOVERY_TABLE_MAX_COLUMNS=100
DISCOVERY_TABLE_MAX_CELL_CHARACTERS=10000
DISCOVERY_TABLE_MAX_TOTAL_CELLS=100000
DISCOVERY_HTML_MARKDOWN_ENABLED=true
DISCOVERY_ANYDOC_ENABLED=true
DISCOVERY_ANYDOC_WORKER_CONCURRENCY=1
DISCOVERY_ANYDOC_TEMP_ROOT=
```

`selected_resources` requires selected public-page extraction. `DISCOVERY_ANYDOC_TEMP_ROOT`, when supplied, must remain inside the project-owned `outputs` directory. Project B must not forward this path or provider secrets.

CLI:

```bash
pnpm discover <request.json> \
  --provider-mode live_search \
  --provider-policy free_only \
  --extraction-mode selected_public_pages \
  --structured-content-mode selected_resources \
  --max-extractions 8 \
  --max-structured-resources 8 \
  --max-document-resources 4 \
  --output outputs/live/search-results.v2.json
```

Opt-in proof:

```powershell
$env:RUN_LIVE_STRUCTURED_CONTENT_TESTS = "1"
pnpm test:live:structured-content
```

See `docs/C1_I5_UNIVERSAL_CONTENT_PARSING.md`.

## C1-J.3 GitHub developer-intelligence configuration

GitHub developer intelligence is separately opt-in through the source-adapter controls:

```text
DISCOVERY_SOURCE_ADAPTER_MODE=selected_sources
DISCOVERY_SOURCE_FAMILIES=developer
DISCOVERY_GITHUB_ENABLED=true
DISCOVERY_GITHUB_MODE=auto
DISCOVERY_GITHUB_API_VERSION=2026-03-10
DISCOVERY_GITHUB_DEPTH=default
```

`DISCOVERY_GITHUB_TOKEN` is optional Project-A-only secret configuration. Without it, public REST remains available anonymously. With it, the client may use authenticated-free rate budget, but `DISCOVERY_GITHUB_PUBLIC_ONLY=true` remains mandatory and every repository is revalidated public before persistence/drill. The token never belongs in CLI flags, output files, telemetry, Doctor messages, public fingerprints, or Project B.

Automatic GitHub CLI token extraction is not enabled. `DISCOVERY_GITHUB_ALLOW_GH_CLI_TOKEN=false` is the supported C1-J.3 setting.

Bounded request/content settings are listed in `.env.example`. Default request concurrency is one. Search and core budgets are managed separately. `403`/`429` responses stop the affected lane unless one server-directed wait fits the configured run budget; already valid artifacts remain usable.

Optional GitHub Discussions require both `DISCOVERY_GITHUB_DISCUSSIONS_ENABLED=true` and configured authenticated-free access. Missing/failed Discussion access never blocks normal GitHub REST intelligence.

CLI example:

```bash
pnpm discover <request.json> \
  --provider-mode live_search \
  --provider-policy free_only \
  --source-adapter-mode selected_sources \
  --source-families developer \
  --github-depth default \
  --github-max-queries 4 \
  --github-max-repositories 8 \
  --github-max-thread-drill 5 \
  --output outputs/live/developer.search-results.v2.json
```

Live proof:

```powershell
$env:RUN_LIVE_GITHUB_TESTS = "1"
pnpm test:live:github
```

Optional live target controls are `DISCOVERY_TEST_GITHUB_REPOSITORY` and `DISCOVERY_TEST_GITHUB_QUERY`. See `docs/C1_J3_GITHUB_DEVELOPER_INTELLIGENCE.md`.

## C1-J.4 YouTube

YouTube is opt-in through `--source-families video`. Important controls include `DISCOVERY_YOUTUBE_ENABLED`, `DISCOVERY_YOUTUBE_DEPTH`, query/result/detail/transcript/comment budgets, subtitle languages, timeouts, and output limits. yt-dlp must already be installed and compatible; Project A never installs it. The adapter always ignores yt-dlp config files, uses no cookies, and performs metadata/text-only operations.

```powershell
pnpm discover <request.json> --provider-mode live_search --provider-policy free_only --source-adapter-mode selected_sources --source-families video --youtube-depth default --output outputs/live/video.search-results.v2.json
pnpm test:live:youtube
```

See `docs/C1_J4_YOUTUBE_VIDEO_TRANSCRIPT_INTELLIGENCE.md`.

## C1-J.5 universal specialized sources

The source family name is `specialized`; `research` is not supported as a top-level source family. Important controls use the `DISCOVERY_SPECIALIZED_*` prefix, including mode (`auto`, `known_only`, `dynamic_only`), dynamic discovery, source/candidate/query/page budgets, coverage and source-score thresholds, optional local registry path, arXiv pacing/result/PDF-drill budgets, Techmeme enablement, Digg enablement, and external-process output limits.

Tech/AI is Pack #1. arXiv and Techmeme are keyless public routes. Digg is optional and requires a separately installed compatible CLI; absence remains `dependency_missing` and never triggers installation.

```powershell
pnpm discover <request.json> --provider-mode live_search --provider-policy free_only --source-adapter-mode selected_sources --source-families specialized --output outputs/live/specialized.search-results.v2.json
pnpm test:live:specialized
pnpm providers:doctor -- --live
```

Dynamic site discovery is executed through the existing Provider Router and therefore obeys the selected provider policy. Under `free_only`, paid credits remain zero. Generic page/feed execution reuses the SSRF-safe public-fetch boundary; page-discovered URLs cannot become arbitrary follow-up routes.

See `docs/C1_J5_UNIVERSAL_SPECIALIZED_SOURCE_INTELLIGENCE.md`.
