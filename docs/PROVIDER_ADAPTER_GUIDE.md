# Provider adapter guide

A provider implements `DiscoveryProvider`, declares a category and `ProviderCapabilityV1`, and returns validated `RawSearchResultV1` records.

## Adapter rules

1. Never make undeclared network calls.
2. Never silently change provider preference or discovery mode.
3. Preserve query, provider, source-zone, search-method, signal-intent, and URL provenance.
4. Use the shared HTTP client for timeout, cancellation, response-size, retry, rate-limit, and schema behavior.
5. Throw structured `ProviderError` or `ProviderHttpError` values with stable safe codes.
6. Never include request headers, API keys, bearer values, or subscription tokens in errors or telemetry.
7. Return provider-specific payload only in optional `raw`; downstream code must not depend on it.
8. Do not score buyer intent, identify contacts, crawl pages, or extract full bodies.
9. Declare accurate provider category, source zones, methods, freshness, geo, language, pagination, structure, cost model, and risk.
10. Add request, response-schema, normalization, auth-redaction, retry, budget, routing, failure, live-opt-in, and contract tests.

## C1-H registry

```text
fixture_search_provider
hacker_news_algolia
hacker_news_firebase (supporting item client)
tavily_search
brave_web_search
```

### Hacker News Algolia

- Public API; no key.
- First page only.
- Relevance endpoint for ordinary queries; date endpoint for freshness-weighted signals.
- Deterministic `comment`, `ask_hn`, and `show_hn` tags only when applicable.
- Stories and comments normalize into existing V2 result fields.
- HTML/script/style/control characters are removed and snippets are length-bounded.

### Hacker News Firebase

- Public API; no key.
- Fetches only selected Algolia item IDs.
- No recursive child traversal, user crawling, or max-item backward walking.
- Deleted, dead, null, malformed, or failed items do not remove the Algolia result.

### Tavily

- `Authorization: Bearer` is constructed only in memory.
- C1-H permits basic general search only.
- `auto_parameters`, generated answers, raw content, images, extraction, crawl, map, and research remain disabled.
- `include_usage` is enabled solely to receive API-reported credits for accurate accounting.
- Explicit ISO country codes are deterministically converted to country names accepted by Tavily; no geography is invented.

### Brave

- Uses only the web search endpoint and `X-Subscription-Token`.
- Query must be non-empty, at most 400 characters, and at most 50 words.
- Result count is bounded and there is no pagination.
- Only `web.results` are normalized.
- Relative age strings are not treated as exact publication timestamps.
- Brave request counts stay in internal telemetry and are not called Tavily credits.

## Routing policy

Do not send every plan to every provider.

- HN-relevant community/developer plans → HN Algolia, then selected Firebase enrichment.
- General/company/publication/news plans → configured broad strategy.
- Unsupported zones → coverage gap.
- `tavily_first` and `brave_first` use ordered fallback.
- `fanout` is for explicitly capped comparison/dedupe runs only.

## Partial failure

One provider failure does not discard successful providers. Preserve the safe error, mark coverage incomplete, and continue when possible. If all attempted providers fail, throw `LIVE_DISCOVERY_ALL_PROVIDERS_FAILED`.
