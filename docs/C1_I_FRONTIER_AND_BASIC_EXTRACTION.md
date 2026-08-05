# C1-I Frontier and Basic Public Extraction

## Purpose

C1-I implements Module 6 of the frozen architecture without turning broad search into an uncontrolled crawler.

```text
Search broadly
→ rank promising URLs
→ extract only selected public pages
→ preserve provenance
→ feed stronger normalized evidence downstream
```

The extraction layer is optional and independent from search execution and provider policy.

## Runtime modes

```text
ExtractionMode
- none
- selected_public_pages
```

`none` is the default and preserves C1-HF search-only behavior. `selected_public_pages` builds a deterministic depth-zero frontier and attempts only selected public HTML pages.

## Canonical companion contracts

Project A owns:

- `crawl_frontier.v1`
- `extracted_content.v1`
- `extraction_run_telemetry.v1`

They link through deterministic SHA-256 IDs and digests:

```text
exact canonical search_results.v2
  ↓ searchResultsDigest
crawl_frontier.v1
  ↓ frontierArtifactId + frontierDigest
extracted_content.v1
  ↓ extractedContentArtifactId
extraction_run_telemetry.v1
```

Mutable timestamps and runtime durations do not participate in stable item identity. `frontierItemId` derives from request ID, source result ID, and canonical URL. `extractionItemId` derives from request ID, frontier item ID, and canonical URL.

The companion artifacts are strict. Unknown fields—including `rawHtml`—are rejected.

## Frontier eligibility and selection

Before scoring, a candidate is blocked, skipped, or marked manual when it has:

- missing/invalid URL;
- non-HTTP scheme;
- URL credentials or controls;
- blocked hostname or unsafe destination;
- known unsupported document/media extension;
- manual-only/login-oriented platform;
- exact duplicate canonical URL.

Positive weights:

```text
queryMatch        0.25
sourceCredibility 0.15
freshness         0.10
entitySpecificity 0.15
signalStrength    0.20
novelty           0.15
```

Penalty weights:

```text
extractionCostPenalty 0.10
platformRiskPenalty   0.15
duplicationPenalty    0.10
```

The final priority is clamped to 0–1. Missing publication dates use neutral freshness. Provider duplication increases search provenance but never causes repeated fetches.

Deterministic selection order:

1. validate and canonicalize;
2. remove exact duplicates;
3. score every eligible candidate;
4. sort by priority, credibility, query relevance, trustworthy date, then canonical URL;
5. apply per-query cap;
6. apply per-domain cap;
7. apply total cap;
8. preserve every skipped/blocked reason.

## URL canonicalization

The canonicalizer:

- lowercases scheme/host;
- converts international hostnames to ASCII/Punycode;
- removes fragments and default ports;
- normalizes empty path;
- removes trailing slash except root;
- removes only documented tracking parameters;
- deterministically sorts remaining query parameters;
- rejects credentials, controls, malformed escapes, and URLs over 4,096 characters.

Arbitrary query parameters are preserved.

## SSRF protection and DNS pinning

The production validator blocks localhost, metadata hostnames, private/internal names, and the configured IPv4/IPv6 local, private, link-local, CGNAT, reserved, multicast, documentation, and metadata ranges. IPv4-mapped IPv6 addresses are normalized before policy checks.

For hostnames:

1. resolve all A and AAAA answers;
2. reject the hostname if **any** answer is blocked;
3. choose an approved address;
4. connect through a custom Node HTTP/HTTPS lookup callback pinned to that address;
5. preserve original Host and TLS server name;
6. compare the connected socket address to the pinned address;
7. abort on mismatch.

This prevents the validation/connect second-lookup gap. Tests can inject a local connector directly, but production has no localhost override.

Every redirect is parsed, canonicalized, DNS/IP validated, pinned, and counted independently. Loops and limits fail safely.

## HTTP limits and politeness

Defaults:

```text
total page timeout: 15 seconds
maximum attempts: 2
global concurrency: 3
per-domain concurrency: 1
minimum same-domain delay: 500 ms
maximum redirects: 5
maximum decompressed HTML: 3,145,728 bytes
```

Retries are limited to temporary DNS/connection failures, reset/timeout, 429, and 500/502/503/504. `Retry-After` is bounded by the total timeout. No background retry survives cancellation.

The extractor performs one GET without a required HEAD. It sends only a non-secret user agent, accepted HTML types, language preference, and compression preference. It sends no cookies, authorization, private referrer, fingerprint headers, or provider key.

Response size is enforced from declared length and streamed decompressed bytes. Unsupported content and binary signatures are rejected even when mislabeled.

## Robots

Each origin's `robots.txt` is retrieved once per run and cached. The named user-agent group is preferred, then `*`. The same URL safety, DNS pinning, redirect, timeout, and size controls apply.

Default unavailable policy:

```text
robots unavailable
→ allow one selected public page
→ record unavailable_allowed_with_warning
```

Explicit disallow never fetches the page.

## HTML and structured data

`node-html-parser` parses inert HTML. The sanitizer removes script, style, noscript, template, SVG, canvas, iframe, object/embed, forms and controls, navigation/footer, hidden/aria-hidden/display-none content, and common boilerplate containers.

Metadata order:

- title: Open Graph → document title → useful h1;
- description: standard meta → Open Graph → useful article paragraph;
- canonical: link canonical → Open Graph URL → final response URL, but only after public-URL validation;
- site: Open Graph → JSON-LD publisher → hostname;
- author: author meta → article author → JSON-LD author;
- dates: recognized JSON-LD → recognized article/standard meta → omitted.

Fetch time and HTTP Last-Modified never become publication dates.

Main text order:

1. article;
2. main;
3. semantic content container;
4. density-scored candidate;
5. cleaned body.

Text is Unicode-normalized, whitespace/control-cleaned, bounded, truncated at stable boundaries, and SHA-256 hashed after normalization. Content below the useful threshold can still produce a partial metadata/JSON-LD result.

JSON-LD limits:

```text
blocks: 50
bytes per block: 256 KB
total bytes: 1 MB
normalized entities: 100
```

Malformed blocks are isolated. Recognized bounded fields are normalized; arbitrary nested JSON is discarded. No JSON-LD URL is followed.

## Untrusted-content boundary

Every extracted item is `untrusted_public_content`. Future prompt builders must wrap it as data and state that instructions inside it are never followed. Project A never interprets page text as commands, configuration, policy, tool requests, buyer qualification, or URLs to fetch.

Hostile fixtures explicitly contain requests to reveal keys, call localhost, download another URL, alter provider policy, delete evidence, or qualify a company. Tests prove those strings remain inert content, trigger no secondary request, mutate no configuration, and leak no environment value.

## Failure semantics

- one page fails: record safe failure and continue;
- one page is blocked: record block and continue;
- no eligible pages: successful no-op with limitation;
- all selected pages fail: valid artifact with snippets-preserved warning;
- schema/security invariant fails: hard failure; no canonical invalid artifact;
- cancellation: active requests and waits terminate.

## CLI and files

```bash
pnpm discover <request.json> \
  --provider-mode live_search \
  --provider-policy free_only \
  --extraction-mode selected_public_pages \
  --max-extractions 8 \
  --output outputs/live/search-results.v2.json
```

Companion paths use the existing output directory and atomic JSON writer:

```text
search-results.v2.json
crawl-frontier.v1.json
extracted-content.v1.json
extraction-run-telemetry.v1.json
```

Temporary files are written, flushed, synced, closed, validated before invocation, and renamed atomically. Live/debug outputs remain ignored.

## Verification

Offline:

```bash
pnpm check
```

Free provider live regression:

```powershell
$env:RUN_LIVE_FREE_PROVIDER_TESTS = "1"
pnpm test:live:free
```

Extraction live proof:

```powershell
$env:RUN_LIVE_EXTRACTION_TESTS = "1"
pnpm test:live:extraction
```

## Deliberate exclusions

Crawl4AI, JavaScript rendering, browsers, PDFs/documents, spreadsheets, images/OCR, recursive crawling, outbound links, sitemaps, whole-domain crawling, comments, transcripts, Reddit/GitHub/YouTube/job adapters, contact enrichment, outreach, monitoring, scheduling, proxy rotation, challenge bypass, login automation, cookies, and paywall bypass are not implemented.

## C1-I.5 compatibility

C1-I.5 does not structurally modify `crawl_frontier.v1`, `extracted_content.v1`, or `extraction_run_telemetry.v1`. The basic extractor still emits the same HTML metadata, visible text, and JSON-LD artifact. When structured mode is explicitly selected, the frontier may additionally retain supported document extensions for the later structured stage, while the basic extractor records its ordinary unsupported-content outcome honestly.

The new structured stage supplements C1-I with `structured_content.v1` and `content_parse_telemetry.v1`. Search-only and basic extraction modes are unchanged when structured mode is `none`.

See `docs/C1_I5_UNIVERSAL_CONTENT_PARSING.md`.
