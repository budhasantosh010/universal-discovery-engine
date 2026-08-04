# Provider adapter guide

A provider implements `DiscoveryProvider`, declares a category and `ProviderCapabilityV1`, and returns validated `RawSearchResultV1` records.

## Adapter rules

1. Never make undeclared network calls.
2. Keep provider execution mode and provider policy independent.
3. Preserve query, provider, source-zone, search-method, signal-intent, and URL provenance.
4. Use the shared HTTP client for timeout, cancellation, response size, retry, rate limits, and content-type validation.
5. Throw stable safe `ProviderError` or `ProviderHttpError` codes.
6. Never include keys, headers, cookies, raw HTML, full bodies, or environment values in errors or telemetry.
7. Provider `raw` is optional provenance; downstream code must not depend on it.
8. Do not crawl, extract full pages, score buyers, identify contacts, or bypass provider challenges inside an adapter. C1-I extraction is a separate consumer of normalized `search_results.v2`.
9. Declare accurate category, zones, methods, freshness, geo, language, structure, cost, and risk.
10. Add sanitized fixtures, parser/schema, normalization, budget, routing, challenge, drift, and opt-in live tests.

## Registry

```text
fixture_search_provider
hacker_news_algolia
hacker_news_firebase
searxng_search
duckduckgo_html_search
startpage_html_search
tavily_search
brave_web_search
```

## Free broad-web adapters

### SearXNG

- Uses a configured existing instance only.
- `GET <baseUrl>/search?q=<query>&format=json`.
- Optional language is sent only when present in the plan.
- Requires an object with `results: array`.
- Accepts only non-empty titles and HTTP/HTTPS URLs.
- Publication date is emitted only when safely parseable.
- Valid zero results are not a failure.
- Missing URL is `unconfigured`; never install or launch an instance.

### DuckDuckGo HTML

- Uses `https://html.duckduckgo.com/html/` with one GET request and no pagination.
- Uses tolerant DOM selectors for organic anchors and snippets.
- Unwraps only the known `uddg` redirect parameter.
- Rejects internal navigation, ads, empty titles, and non-HTTP URLs.
- Detects CAPTCHA/automated-query/interstitial pages and returns `DDG_CHALLENGE_DETECTED`.
- Never attempts bypass or cookie harvesting.

### Startpage HTML

- Uses `https://www.startpage.com/sp/search?query=...` with no pagination.
- Uses semantic selector fragments such as result title/link/description rather than one generated class.
- Removes script/style elements and control characters before text extraction.
- Detects challenge pages and schema drift separately from legitimate zero results.

HTML adapters use `node-html-parser`. Global regex parsing is prohibited; regex is limited to known redirects, challenge markers, and cleanup.

## Paid and HN adapters

### Hacker News Algolia/Firebase

Algolia performs bounded public search. Firebase enriches only selected item IDs and never recursively traverses comments.

### Tavily

Basic search only. Keys exist only in in-memory headers. Usage credits come from the provider response. Extract/Crawl/Map/Research remain excluded.

### Brave

Web search only. Request counts stay in telemetry and are never reinterpreted as Tavily credits.

## Routing

```text
HN plans → Algolia → bounded Firebase enrichment

free_only broad web
→ SearXNG → DDG → Startpage

balanced broad web
→ complete free ladder → useful coverage → existing paid strategy if needed

paid_deep broad web
→ existing tavily_first/brave_first/fanout strategy
```

Before execution the router verifies category/policy compatibility, capability support, budget availability, and configuration. A paid provider under `free_only` raises `PAID_PROVIDER_BLOCKED_BY_POLICY` before its HTTP client can run.

## Extraction is not a provider adapter

C1-I runs only after search results are normalized and deduplicated. Provider adapters do not fetch result pages, emit extraction artifacts, or place page bodies in `raw`. The frontier and extractor live under `src/extraction` and consume provider-neutral result fields.

The extraction URL canonicalizer is stricter than search-result cleanup because it protects an outbound network boundary. It rejects unsupported schemes, credentials, controls, unsafe hosts and addresses; validates all DNS answers; pins the connection; verifies the remote address; and revalidates redirects. Do not move those protections into individual providers or bypass them with provider-specific fetch code.

## URL normalization

Unwrap provider redirects first, then canonicalize scheme/host case, default ports, fragments, trailing slash, and known tracking parameters only:

```text
utm_source utm_medium utm_campaign utm_term utm_content utm_id
gclid fbclid msclkid mc_cid mc_eid ref_src
```

Do not delete arbitrary query parameters.

## Partial failure

One provider failure is recorded and the ladder continues. Query-level all-provider failure may coexist with successful plans. Run-level failure is emitted only when no selected live provider succeeds. Successful zero results and insufficient coverage remain distinct outcomes.
