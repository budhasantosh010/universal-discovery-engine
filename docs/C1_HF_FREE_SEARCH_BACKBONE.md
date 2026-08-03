# C1-HF — Free Search Backbone

## Status

C1-HF adds a provider-independent free broad-web path while preserving fixture execution, the C1-H HN/Tavily/Brave adapters, and the unchanged `search_results.v2` contract.

## Execution model

```text
Cluvvi or CLI request
→ discovery_request.v1
→ provider router
→ live provider policy
→ normalized and deduplicated search snippets
→ search_results.v2
→ live_provider_run_telemetry.v1
→ provider_policy_trace.v1
```

## Policies

### free_only

- Runs HN and the free broad-web ladder.
- Hard-blocks Tavily and Brave before HTTP execution.
- Uses zero paid credits.
- Returns the best available free results even when coverage thresholds remain unmet.
- Distinguishes all-provider failure from successful zero or low coverage.

### balanced

- Runs the complete free ladder first.
- Evaluates accepted results, unique domains, duplicate ratio, and relevance ratio.
- Uses the existing Tavily/Brave strategy only after a failed threshold.
- Records the exact threshold failure and paid-fallback reason.

### paid_deep

- Preserves C1-H immediate paid routing and optional fanout.
- Remains explicit and budget-limited.

## Free ladder

```text
1. SearXNG when configured
2. DuckDuckGo HTML
3. Startpage HTML
```

Every step merges and deduplicates prior results before the next coverage decision. There is no pagination, recursive expansion, browser execution, proxy rotation, CAPTCHA bypass, or cookie extraction.

## Provider Doctor V2

`provider_health_report.v1` contains configuration checks, safe health state, bounded live-probe status, latency, and suggested fixes.

```bash
pnpm providers:doctor
pnpm providers:doctor -- --live
pnpm providers:doctor -- --live --consume-credit
```

The default is guaranteed zero-network. Free live mode never calls Tavily or Brave. Paid probes require explicit consent.

## Policy trace

`provider_policy_trace.v1` records:

- policy;
- query/source zone/search method;
- attempt order;
- attempted or skipped state;
- success, zero, insufficient, failure, block, or budget outcome;
- accepted results, unique domains, and duplicate ratio;
- safe failure code;
- final decision;
- paid fallback reason.

It excludes keys, headers, raw HTML, response bodies, environment values, and private data.

## Limitations

Free HTML endpoints may change markup, rate-limit requests, or return challenge pages based on network conditions. Those states are diagnosed honestly and trigger the next provider. Search snippets are not full-page evidence and are not identity or contact verification.

SearXNG is optional and externally operated. This milestone does not install it.

## Next boundary

C1-I may add explicitly approved page fetching and extraction. C1-HF itself performs no crawling or extraction.
