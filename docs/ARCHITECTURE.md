# Architecture

## C1-J.2 community source-adapter stage

C1-J.2 extends the existing source-adapter layer with an independently selectable `community` family. The Reddit runner performs deterministic mission query planning, bounded subreddit targeting, global/targeted Atom RSS retrieval, optional Shreddit listing enrichment, score-only broad-listing enrichment for RSS-discovered threads, paced Arctic Shift score/comment-count backfill, exact local temporal filtering, relevance-first ranking, bounded 3/5/8 thread drill, Shreddit comment parsing when available, deterministic community signals, and community-specific telemetry.

Frozen `thread.v1` and `comment_collection.v1` remain unchanged. Collection-level provenance, query/subreddit context, engagement source/staleness, comment permalinks, manifests, and signal evidence are carried in new companion artifacts. All public Reddit text is `untrusted_public_content`; challenge/rate/schema failure is classified and degraded without bypass. The community family has no authenticated or paid Reddit route.

## C1-J source-adapter and hiring stage

C1-J adds a companion source-family layer after search/frontier/extraction/structured parsing. The layer owns deterministic target planning, official careers discovery, board relationship validation, provider retrieval, job normalization/deduplication, hiring-signal analysis, and source-adapter telemetry. It reuses the existing Provider Router, SSRF-safe public fetch path, cancellation, retries, budgets, atomic artifact writer, and Provider Doctor; it does not create a parallel network client or modify frozen upstream contracts.

The canonical outputs are `source_target_plan.v1`, `job_collection.v1`, `hiring_signals.v1`, and `source_adapter_run_telemetry.v1`. Project B must validate independent schema snapshots across the process/file bridge. Source adapters are off by default. SmartRecruiters is `authenticated_free` and optional; missing authentication is a non-fatal adapter state that permits JSON-LD and generic-page fallbacks.

The hiring family is read-only. No candidate, application, private ATS, employee, recruiter, contact, login, browser-automation, monitoring, or historical-delta path exists in this milestone.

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
→ optional selected_public_pages extraction
   ├── deterministic crawl_frontier.v1
   ├── SSRF-safe DNS-pinned public HTTP
   ├── inert metadata / visible text / JSON-LD extraction
   ├── extracted_content.v1
   └── extraction_run_telemetry.v1
```

`discovery_request.v1`, `search_results.v2`, `live_provider_run_telemetry.v1`, and `provider_policy_trace.v1` remain unchanged. C1-I adds companion artifacts rather than extending provider payloads.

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

ExtractionMode
- none
- selected_public_pages
```

Fixture execution and extraction mode `none` remain the normal defaults. A live policy is meaningful only in `live_search` mode; extraction mode is independent from both provider controls.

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

## C1-I extraction boundary

Search providers remain snippet/result-metadata adapters. The extraction layer receives the exact validated `search_results.v2` artifact, calculates its canonical digest, builds a deterministic depth-zero frontier, and opens only selected public URLs.

The extractor has its own network implementation because the provider fetch client cannot pin DNS. The safe connector resolves and validates all A/AAAA answers, pins Node HTTP/HTTPS lookup to one approved address, preserves the original Host header and TLS SNI, verifies the remote socket address, and repeats the complete check for every redirect. There is no production private-network override.

`crawl_frontier.v1` preserves every candidate, priority component, reason, risk, and selected/skipped/blocked/manual status. `extracted_content.v1` stores only bounded normalized metadata, visible text, recognized JSON-LD, hashes, outcomes, and limitations. `extraction_run_telemetry.v1` stores safe counts and timings without request headers, cookies, DNS addresses, raw HTML, or response bodies.

One page failure is isolated. No eligible pages and all-page failure remain valid extraction outcomes with search snippets still available. Contract or security invariant failure is fatal and canonical invalid artifacts are not written.

## Boundaries

C1-I authorizes only bounded depth-zero public HTML/XHTML/direct JSON-LD extraction. It does not install SearXNG, use Crawl4AI/Firecrawl/Scrapy, automate a browser, render JavaScript, extract PDFs/documents/images, run OCR, follow outbound links, crawl sitemaps or domains, bypass challenges, rotate proxies, harvest cookies, query Reddit/YouTube/GitHub/jobs/comments/transcripts, enrich contacts, send outreach, monitor sources, schedule runs, or recursively expand entities.

## C1-I.5 structured-content boundary

C1-I.5 adds a fourth independent control plane:

```text
StructuredContentMode
- none
- selected_resources
```

`selected_resources` requires `selected_public_pages` extraction. It reuses the exact C1-I frontier and SSRF-safe connector, then routes verified HTML to a deterministic sanitized GFM serializer or verified document bytes to an isolated `@firecrawl/anydoc@0.1.6` worker.

Canonical companion artifacts:

```text
structured_content.v1
content_parse_telemetry.v1
```

The parser stage owns bounded Markdown, sections, tables, safe links, footnotes, asset metadata, quality, parser outcomes, and worker telemetry. It never owns search planning, provider policy, recursive fetching, entity inference, buyer qualification, OCR, JavaScript rendering, or external-link traversal.

Document input and temporary sidecars remain inside project-owned ignored output storage. Worker commands use fixed argument arrays without a shell. Provider secrets and complete environment state are not forwarded. Timeout or cancellation terminates the complete worker process tree. Input and asset bytes are discarded after conversion.

See `docs/C1_I5_UNIVERSAL_CONTENT_PARSING.md` for the complete contract and security boundary.

## C1-J.3 GitHub developer source boundary

C1-J.3 adds `developer` beside the existing `hiring` and `community` source families. It remains downstream of the frozen `search_results.v2` boundary and does not alter the frozen discovery request/search/extraction/structured/hiring/Reddit contracts.

```text
search_results.v2
→ developer_source_plan.v1
→ public GitHub repository verification
→ developer_repository_collection.v1
→ universal thread.v1 + developer thread manifest/metadata
→ bounded issue/PR/Discussion drill
→ universal comment_collection.v1 + developer comment manifest/metadata
→ bounded public release metadata
→ developer_signals.v1
→ developer_source_run_telemetry.v1
```

Project A owns GitHub network access and optional authentication. Search syntax is engine-owned after reserved-qualifier sanitation. Global and repository-scoped search inject public-only constraints, and every candidate repository is independently verified `private=false` and public before persistence or drill. A token can change only request budget, never resource visibility accepted by the product.

The GitHub client reuses the existing bounded HTTP primitive, restricts requests to `api.github.com`, serializes requests by default, records safe core/search/graphql rate-limit snapshots, respects at most one bounded `Retry-After`/reset wait, and stops a limited lane without discarding already valid artifacts. REST access is GET-only; the optional Discussions endpoint uses a GraphQL read query and never a mutation.

Universal threads/comments remain untrusted public content. GitHub author handles and author-association values remain source attribution only. Repository popularity, reactions, comment counts, release activity, maintainer participation, and deterministic developer signals are evidence observations—not buyer identity, employment identity, contact identity, budget, purchase intent, representative demand, or growth claims.

C1-J.3 does not clone repositories, fetch source files/diffs/patches, download release assets, execute repository code, use private repositories, write to GitHub, enrich developers, or contact authors. See `docs/C1_J3_GITHUB_DEVELOPER_INTELLIGENCE.md`.

## C1-J.4 video intelligence

```text
discovery_request.v1
→ video_source_plan.v1
→ video_collection.v1
→ transcript_manifest.v1 + frozen transcript.v1 files
→ video_comment_manifest.v1 + bounded comments
→ video_signals.v1
→ video_source_run_telemetry.v1
```

Project A owns the yt-dlp process boundary. yt-dlp is an operator dependency, not a runtime-installed package. The adapter uses `shell:false`, fixed args, `--ignore-config`, `--no-cookies`, bounded stdout/stderr, timeouts/cancellation, complete process-tree termination, and temporary subtitle cleanup. No audio/video media is downloaded. See `docs/C1_J4_YOUTUBE_VIDEO_TRANSCRIPT_INTELLIGENCE.md`.

## C1-J.5 universal specialized-source intelligence

The fifth executable source family is `specialized`; there is no top-level `research` family.

```text
discovery_request.v1 (frozen)
→ specialized_source_context.v1
→ trusted pack/source registry + coverage
→ optional bounded Provider-Router source discovery
→ specialized_source_candidates.v1
→ specialized_source_plan.v1
→ allowlisted dedicated or trusted generic site/feed/page routes
→ specialized_findings.v1
→ specialized_signals.v1
→ specialized_source_run_telemetry.v1
```

The specialized registry is data-only and canonically digested. Runtime candidates never acquire executable capability. Dedicated execution is restricted to an explicit adapter allowlist. Generic page access reuses the existing SSRF/robots/redirect/challenge pipeline. Downloaded content cannot create new fetch routes; trusted feed URLs must originate in validated registry/operator data and match the source registrable domain.

Tech/AI is Pack #1 only: arXiv public Atom API, Techmeme public archive/generic fallback, and optional separately installed Digg CLI. Coverage and dynamic discovery are mission/signal-specific so unrelated industries are not forced through Tech/AI. See `docs/C1_J5_UNIVERSAL_SPECIALIZED_SOURCE_INTELLIGENCE.md`.

C1-J.4/J.5 remain public, read-only, zero-paid evidence acquisition. They do not add buyer/contact identity enrichment, outreach, monitoring, arbitrary crawling, arbitrary executable adapters, runtime installs, challenge bypasses, or C1-JF/later behavior.
