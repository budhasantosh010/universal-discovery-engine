# C1-J.2 Reddit Keyless Community Intelligence

## Status

C1-J.2 adds an opt-in, read-only `community` source family for public Reddit evidence. It preserves all frozen C1-HF, C1-I, C1-I.5, C1-J.0, and C1-J.1 contracts.

## Public keyless routes

- Reddit Atom/RSS search and subreddit listing feeds for discovery breadth.
- Reddit Shreddit server-rendered listing partials for live public engagement when available.
- Reddit Shreddit comment partials for bounded top-comment drill when available.
- Arctic Shift public post-ID lookup as paced, bounded, best-effort score/comment-count backfill when live engagement is missing.

No Reddit OAuth, login, cookies, browser automation, challenge bypass, paid Reddit API, private communities, mod tools, direct messages, voting, posting, or account mutation are used.

## Artifact model

The frozen `thread.v1` and `comment_collection.v1` artifacts remain one-thread and one-thread-comment-collection artifacts. C1-J.2 adds companions rather than widening those frozen contracts:

- `community_source_plan.v1`
- `thread_manifest.v1`
- `community_thread_context.v1`
- individual `thread.v1` artifacts
- `comment_collection_manifest.v1`
- `community_comment_context.v1`
- individual `comment_collection.v1` artifacts
- `community_signals.v1`
- `community_source_run_telemetry.v1`

All IDs and manifest digests are deterministic. Manifests permit only bounded run-relative artifact paths. Cross-artifact validation rejects request mismatches, bad digests, orphan references, unsafe/non-Reddit community URLs, impossible telemetry, and prohibited definitive inference.

## Deterministic planning and retrieval

The runner creates bounded semantic query families from the mission, identifies explicit and evidence-backed subreddits, caps discovered/selected communities, runs global RSS first, then bounded targeted RSS/listing retrieval, merges by canonical Reddit thread identity, applies exact local temporal filtering, and ranks with deterministic relevance first plus a bounded engagement/freshness contribution.

Dedicated communities are allowed a cautious relevance-floor exemption. Broad communities are not: unrelated viral posts cannot enter or outrank relevant evidence merely through engagement. Listing results derived only to enrich RSS-discovered posts are score-only and cannot inject unrelated discovery results.

Unknown dates remain unknown and receive reduced date confidence. Missing engagement remains missing; a real observed zero is preserved as zero.

## Drill policy

The default maximum selected thread drill is depth-dependent:

- `quick`: 3
- `default`: 5
- `deep`: 8

Comment retrieval is separately bounded by per-thread and total-comment limits plus an overall enrichment time budget. Comment-route failure degrades to thread evidence; it does not erase successful discovery.

## Deterministic community signals

C1-J.2 can emit cautious rule-based signals for:

- pain
- complaint
- workflow friction
- switching intent
- alternative search
- recommendation request
- competitor dissatisfaction
- feature request
- implementation difficulty
- pricing concern
- support problem
- manual workaround

Signals use explicit versioned rules, thread-level independence, bounded corroboration, relevance and ambiguity adjustments, and negation/false-positive guards. Public Reddit text is always `untrusted_public_content`; instructions inside posts/comments are data and are never executed.

Signals do not prove purchase intent, budget, buyer identity, authority, representativeness, market size, or that the author is a customer.

## Engagement truthfulness

Live Shreddit observations take precedence over archive observations. Arctic Shift is labeled as a point-in-time archive snapshot and never overwrites a live score. Staleness/source provenance is carried in C1-J.2 context companions because the frozen universal engagement contract is not widened.

## Failure behavior

Reddit challenge/interstitial, rate-limit, schema-drift, timeout, invalid-response, and network failures are classified explicitly. The engine never attempts challenge bypass. Optional listing/comment/archive degradation preserves usable RSS/thread evidence. `REDDIT_ALL_KEYLESS_ROUTES_FAILED` is reserved for runs where all bounded discovery routes fail and no thread evidence survives.

## Reference architecture

The implementation inspected `mvanhorn/last30days-skill` at commit `52f53312ff2f272e16bbc1785e1c04f9d9c19b31`. Borrowed ideas include RSS breadth, Shreddit listing/comment parsing, paced Arctic Shift backfill, dedicated-community floor exemption, broad-listing noise protection, and relevance-first ranking. C1-J.2 improves truthfulness by distinguishing missing engagement from real zero values and by persisting source/staleness provenance in explicit companion artifacts.

## Scope boundary

C1-J.2 does not add authenticated Reddit APIs, private subreddit access, user profiling, contact enrichment, outreach, monitoring/alerts, posting/replying/voting, account login, browser automation, or challenge circumvention.
