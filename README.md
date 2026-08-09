# Universal Discovery Engine

## Current milestone: C1-J.3 GitHub developer intelligence

The engine now has three opt-in, read-only source families: `hiring` from C1-J.0/C1-J.1, `community` from C1-J.2, and `developer` from C1-J.3. Developer intelligence adds bounded public GitHub repository, issue, pull-request, conversation/review-comment, published-release, optional authenticated Discussions, rate-limit, and deterministic developer-signal handling through the same standalone source-adapter boundary.

Source adapters remain disabled by default. C1-J.3 keeps GitHub public-only and read-only: no private repository ingestion, GitHub writes, clone/archive/source-code retrieval, release-asset downloads, code execution, developer identity/contact enrichment, or outreach. Optional Project A authentication only increases the available free request budget and never widens the public-only product boundary. All GitHub text is untrusted public content, and developer signals do not establish budget, buyer identity, authority, purchase intent, representativeness, or market size.

Provider-independent discovery infrastructure that compiles `discovery_request.v1`, plans searches, routes replaceable providers, normalizes and deduplicates results, reports coverage honestly, and writes validated `search_results.v2` artifacts.

C1-I adds a separate, opt-in frontier and basic public-page extraction layer. C1-I.5 adds an independent structured-content stage without changing the frozen search or C1-I contracts:

```text
Search broadly
→ normalize and deduplicate search results
→ score every eligible public URL
→ select a bounded frontier
→ validate URL, DNS, destination IP, redirects, and robots policy
→ basic HTML metadata, visible text, and JSON-LD extraction
→ optional structured-content router
   ├─ sanitized HTML/XHTML → deterministic GFM Markdown
   └─ PDF/office/OpenDocument/RTF/EPUB/CSV → isolated AnyDoc worker
→ structured_content.v1 + content_parse_telemetry.v1
```

It does **not** crawl every result, follow outbound links, render JavaScript, execute macros or formulas, perform OCR, or change frozen contracts.

## Independent runtime controls

```text
Provider execution mode
- fixture_only
- live_search

Live provider policy
- free_only
- balanced
- paid_deep

Extraction mode
- none
- selected_public_pages

Structured content mode
- none
- selected_resources

Source-adapter mode
- none
- selected_sources

Source families when selected
- hiring
- community
- developer
- hiring,community
- community,developer
- hiring,community,developer
```

Defaults remain deterministic and network-free:

```text
DISCOVERY_PROVIDER_MODE=fixture_only
DISCOVERY_LIVE_PROVIDER_POLICY=free_only
DISCOVERY_EXTRACTION_MODE=none
DISCOVERY_STRUCTURED_CONTENT_MODE=none
DISCOVERY_SOURCE_ADAPTER_MODE=none
DISCOVERY_SOURCE_FAMILIES=
```

`free_only` hard-blocks Tavily and Brave before execution. `balanced` runs the complete free ladder first and permits paid fallback only after deterministic coverage failure. `paid_deep` permits immediate bounded paid execution. Extraction is independent. Structured parsing is separately opt-in and requires selected public-page extraction.

## Search providers

- `fixture_search_provider`
- `hacker_news_algolia`
- `hacker_news_firebase`
- `searxng_search`
- `duckduckgo_html_search`
- `startpage_html_search`
- `tavily_search`
- `brave_web_search`

Free broad-web order:

```text
SearXNG when configured
→ DuckDuckGo HTML
→ Startpage HTML
→ honest incomplete coverage
```

SearXNG requires an already-running configured instance. This repository does not install Docker, WSL, Linux services, or SearXNG. DuckDuckGo and Startpage adapters use bounded public HTML search with challenge detection and no bypass behavior.

## Install and verify

```bash
pnpm install
pnpm check
```

Ordinary tests never make network requests. Node.js 24+ and pnpm 9.15.9 are required. Reddit live verification remains separately gated. C1-J.3 GitHub live verification uses `RUN_LIVE_GITHUB_TESTS=1 pnpm test:live:github`; it defaults to a safe public technical repository/query and may use an already-configured Project A `DISCOVERY_GITHUB_TOKEN` without ever printing or forwarding it.

## Reddit keyless community intelligence

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --provider-policy free_only \
  --source-adapter-mode selected_sources \
  --source-families community \
  --reddit-depth quick \
  --reddit-max-queries 2 \
  --reddit-max-subreddits 4 \
  --reddit-max-threads 25 \
  --reddit-max-thread-drill 3 \
  --output outputs/live/community.search-results.v2.json
```

Community output includes a deterministic source plan, thread manifest/context, individual thread artifacts, comment-collection manifest/context, individual selected comment collections, deterministic community signals, and community telemetry. See `docs/C1_J2_REDDIT_KEYLESS_COMMUNITY_INTELLIGENCE.md`.

## GitHub developer intelligence

```bash
pnpm discover examples/video-editing-live.json \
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

Developer output includes `developer_source_plan.v1`, `developer_repository_collection.v1`, universal `thread.v1` and `comment_collection.v1` files with developer manifests/metadata, `developer_signals.v1`, and `developer_source_run_telemetry.v1`. GitHub credentials are Project-A-only configuration; there is no token CLI flag and automatic `gh auth token` discovery is not used. See `docs/C1_J3_GITHUB_DEVELOPER_INTELLIGENCE.md`.

## Search-only commands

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

Balanced and paid-deep retain the same command shape with their explicit policy names.

## Selected public-page extraction

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --provider-policy free_only \
  --extraction-mode selected_public_pages \
  --max-extractions 3 \
  --output outputs/live/extracted.search-results.v2.json
```

`--max-extractions` is a non-secret override for the total selected-page cap. The CLI does not accept network-policy overrides, DNS test hooks, cookies, credentials, or provider keys.

The selection policy defaults to:

```text
maximum selected URLs: 8
maximum per query: 3
maximum per domain: 2
minimum priority: 0.45
maximum depth: 0
```

Frontier scoring is deterministic. It combines query match, source credibility, trustworthy freshness, entity specificity, signal strength, and novelty, then subtracts extraction-cost, platform-risk, and duplication penalties. Missing dates remain neutral rather than becoming falsely fresh.

## Companion artifacts

Search-only live execution writes:

```text
search_results.v2
live_provider_run_telemetry.v1
provider_policy_trace.v1
```

Selected extraction additionally writes:

```text
crawl_frontier.v1
extracted_content.v1
extraction_run_telemetry.v1
```

The three C1-I artifacts carry deterministic IDs and digests linking them to the exact canonical `search_results.v2` input. They are companion artifacts; these frozen contracts remain unchanged:

- `discovery_request.v1`
- `search_results.v2`
- `live_provider_run_telemetry.v1`
- `provider_policy_trace.v1`

No normal artifact contains raw HTML, request headers, response cookies, DNS addresses, local interfaces, full environment data, or provider credentials.

## Safe public HTTP boundary

Before every page request and redirect, the extractor:

- accepts only HTTP and HTTPS;
- rejects URL credentials, control characters, malformed percent escapes, and URLs over 4,096 characters;
- canonicalizes hostnames to ASCII, removes fragments/default ports and only known tracking parameters;
- blocks local, private, link-local, carrier-grade NAT, reserved, multicast, documentation, and cloud-metadata addresses for IPv4 and IPv6;
- resolves all A and AAAA records and rejects the hostname if any destination is blocked;
- pins the connection to an approved resolved address while preserving the original Host header and TLS SNI;
- verifies the connected socket address matches the pinned address;
- revalidates every redirect and rejects loops or excessive redirects;
- enforces robots policy through the same safe network path;
- sends no cookies, authorization, private referrer, browser fingerprint, or provider API key;
- limits total attempts, timeout, global concurrency, per-domain concurrency, and same-domain delay;
- enforces both declared and streamed **decompressed** response-size limits;
- accepts only HTML, XHTML, or direct JSON-LD after limited content sniffing;
- rejects challenge, login, access-denied, consent-only, JavaScript-only, unsupported, or disguised binary responses.

There is no production flag that allows localhost or disables SSRF protection.

## Extraction output

The inert HTML parser removes scripts, styles, frames, forms, navigation, footer/boilerplate, hidden content, and remote-resource behavior. It never executes JavaScript or CSS.

Deterministic extraction includes:

- title, description, canonical URL, author, site name, language, and trustworthy publication/modification dates;
- visible main text through article → main → semantic container → text-density → cleaned body fallback;
- headings, paragraphs, lists, blockquotes, and simple table text;
- normalized/truncated text, word/character counts, extraction method, and SHA-256 content hash;
- bounded recognized JSON-LD entities for Article, NewsArticle, BlogPosting, Organization, Corporation, LocalBusiness, Product, SoftwareApplication, JobPosting, Event, FAQPage, and WebPage.

Arbitrary meta tags and arbitrary JSON-LD fields are discarded. The extractor does not fetch `@id`, `sameAs`, canonical, image, or linked URLs discovered inside the page.

All downloaded material is classified:

```text
untrusted_public_content
```

It is evidence data only. Instructions inside a page cannot change provider policy, request another URL, invoke tools, expose secrets, or qualify a buyer.

## Partial failure

One page failure or block never destroys valid search results or other extraction outcomes. No eligible pages is a successful no-op with coverage limitations. If every selected page fails, `extracted_content.v1` remains valid, reports zero useful extractions, and explicitly preserves search snippets as fallback evidence. A schema or security invariant failure is fatal and prevents canonical invalid artifacts from being emitted.

## Configuration

Copy `.env.example` to ignored `.env.local`. Free providers and the basic public extractor require no secrets. Important extraction settings:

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

Structured parsing settings:

```text
DISCOVERY_STRUCTURED_CONTENT_MODE=none
DISCOVERY_STRUCTURED_MAX_RESOURCES=8
DISCOVERY_STRUCTURED_MAX_DOCUMENT_RESOURCES=4
DISCOVERY_DOCUMENT_MAX_BYTES=20971520
DISCOVERY_DOCUMENT_PARSE_TIMEOUT_MS=30000
DISCOVERY_MARKDOWN_MAX_CHARACTERS=250000
DISCOVERY_SECTIONS_MAX_PER_RESOURCE=2000
DISCOVERY_TABLES_MAX_PER_RESOURCE=100
DISCOVERY_ANYDOC_ENABLED=true
DISCOVERY_ANYDOC_WORKER_CONCURRENCY=1
```

AnyDoc is pinned to `@firecrawl/anydoc@0.1.6` under the MIT License. Supported document formats, worker isolation, table limits, OCR/manual outcomes, and artifact contracts are documented in `docs/C1_I5_UNIVERSAL_CONTENT_PARSING.md`.

See `docs/LIVE_PROVIDER_CONFIGURATION.md`, `docs/C1_I_FRONTIER_AND_BASIC_EXTRACTION.md`, and `docs/C1_I5_UNIVERSAL_CONTENT_PARSING.md`.

## Provider Doctor

```bash
pnpm providers:doctor
pnpm providers:doctor -- --live
pnpm providers:doctor -- --live --consume-credit
```

Doctor remains provider-focused and does not crawl pages. Its default invocation makes zero network requests.

## Opt-in live tests

Free search:

```powershell
$env:RUN_LIVE_FREE_PROVIDER_TESTS = "1"
pnpm test:live:free
```

Extraction:

```powershell
$env:RUN_LIVE_EXTRACTION_TESTS = "1"
pnpm test:live:extraction
```

The extraction suite proves a controlled deterministic public-page extraction, real free search followed by at most three selected-page attempts with zero paid usage, and honest challenge-page blocking. It never asserts or commits full third-party page text.

Structured content:

```powershell
$env:RUN_LIVE_STRUCTURED_CONTENT_TESTS = "1"
pnpm test:live:structured-content
```

The structured suite proves safe HTML Markdown, a bounded public text PDF, local office-document conversion, OCR-required classification, temporary-byte cleanup, and a free-search-to-document attempt with zero paid usage. It never commits downloaded third-party documents or complete page text.

## C1-J.4 / C1-J.5 source intelligence

The executable source-family set is now:

```text
hiring | community | developer | video | specialized
```

`video` adds bounded public YouTube search, metadata, subtitles/transcripts, optional comments, deterministic video signals, and zero-paid telemetry. It uses a separately installed compatible yt-dlp through the hardened no-shell external-process helper and never downloads audio/video media or uses cookies. See `docs/C1_J4_YOUTUBE_VIDEO_TRANSCRIPT_INTELLIGENCE.md`.

`specialized` is the universal specialist-source family. It keeps `discovery_request.v1` frozen, derives `specialized_source_context.v1`, selects versioned data-only source packs, measures coverage, and may perform bounded gap-driven dynamic source discovery through the existing Provider Router. Tech/AI is Pack #1, with public arXiv, Techmeme, and optional separately installed Digg CLI routes. There is deliberately no top-level `research` family. See `docs/C1_J5_UNIVERSAL_SPECIALIZED_SOURCE_INTELLIGENCE.md`.

Live proofs:

```powershell
pnpm test:live:youtube
pnpm test:live:specialized
pnpm providers:doctor -- --live
```

## Scope

The current Project A runtime includes provider-independent search, selected public-page extraction, universal structured/document parsing, public hiring, Reddit community, GitHub developer, YouTube video/transcript, and universal specialized-source intelligence. It still excludes OCR implementation, paid document parsing, Crawl4AI/Firecrawl APIs, browser/JavaScript rendering, recursive/full-domain crawling, arbitrary outbound-link or attachment following, media downloads, account automation, arbitrary executable adapters, runtime package installation, private-resource access, contact enrichment, outreach, monitoring, proxy rotation, CAPTCHA solving, login automation, cookie extraction, or paywall bypass. C1-JF and later milestones are not started.
