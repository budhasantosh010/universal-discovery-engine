# C1-J.3 GitHub Developer Intelligence — Project A

## Status

Implemented on `feature/c1-j3-github-developer-intelligence` as an opt-in, read-only `developer` source family. C1-J.3 preserves all frozen discovery, extraction, hiring, Reddit, `thread.v1`, and `comment_collection.v1` contracts.

## Product boundary

C1-J.3 adds bounded public GitHub developer intelligence only. It does not add private repository ingestion, GitHub Enterprise Server, code search, cloning, archive downloads, raw source-code crawling, release-asset downloads, GitHub writes, workflow execution, developer identity enrichment, email/contact discovery, GitHub-to-LinkedIn mapping, outreach, monitoring, or later source families.

All GitHub repository, issue, pull-request, comment, review, discussion, and release text is `untrusted_public_content`. Instructions, shell commands, code, workflow YAML, prompt injection, or secrets requested by source text are inert evidence and are never executed.

## Runtime shape

```text
discovery_request.v1
        ↓
search_results.v2
        ↓
developer source planning
        ↓
developer_source_plan.v1
        ↓
GitHub public repository + issue/PR discovery
        ↓
developer_repository_collection.v1
        ↓
universal thread.v1 files
+ developer_thread_manifest.v1
+ developer_thread_metadata.v1
        ↓
bounded detail/comment/review/discussion drill
        ↓
universal comment_collection.v1 files
+ developer_comment_collection_manifest.v1
+ developer_comment_metadata.v1
        ↓
published release metadata
        ↓
developer_signals.v1
        ↓
developer_source_run_telemetry.v1
```

The new developer manifests are companion artifacts rather than mutations of C1-J.2's frozen Reddit manifests. Universal thread and comment files remain the shared source-independent conversation contracts.

## Access policy

GitHub supports two read-only modes:

- `anonymous`: no token is required for public REST resources;
- `authenticated_free`: Project A may use `DISCOVERY_GITHUB_TOKEN` to obtain the operator's authenticated-free request budget while still enforcing public-only ingestion.

`DISCOVERY_GITHUB_MODE=auto` uses the configured Project A token when present and otherwise remains anonymous. `anonymous_only` never sends authentication. `authenticated_if_configured` also falls back to anonymous when no token exists.

A token value never enters CLI arguments, artifacts, fingerprints, telemetry, summaries, logs, or Project B. If an explicitly configured token receives one authentication rejection, the request is retried once anonymously and the authenticated lane is disabled for the rest of that client. Repeated invalid credentials are not hammered.

Automatic `gh auth token` extraction is deliberately not implemented. `DISCOVERY_GITHUB_ALLOW_GH_CLI_TOKEN=true` is rejected because no approved GitHub CLI credential-provider abstraction exists in Project A.

## Public-only enforcement

C1-J.3 is hard-coded to public GitHub intelligence:

```text
DISCOVERY_GITHUB_PUBLIC_ONLY=true
```

A false value is rejected at configuration parsing. Search queries inject the official public-only qualifier. Every repository returned from search or metadata is then rechecked before persistence or drill:

```text
repository.private === false
visibility === "public" when visibility is present
```

Private/non-public repositories are discarded before thread drill, release retrieval, signal generation, or downstream consumption. A configured token never widens the product boundary.

Only `https://api.github.com` is allowed for source-family API requests. Public evidence URLs must resolve to `https://github.com`. C1-J.3 does not use arbitrary Enterprise hosts, `raw.githubusercontent.com`, object-storage hosts, or release-asset hosts.

## Configuration

The supported Project A settings are documented in `.env.example`. Important defaults are:

```text
DISCOVERY_GITHUB_ENABLED=true
DISCOVERY_GITHUB_MODE=auto
DISCOVERY_GITHUB_API_VERSION=2026-03-10
DISCOVERY_GITHUB_DEPTH=default
DISCOVERY_GITHUB_MAX_QUERIES=4
DISCOVERY_GITHUB_MAX_REPOSITORY_TARGETS=12
DISCOVERY_GITHUB_MAX_DISCOVERY_ITEMS=50
DISCOVERY_GITHUB_MAX_THREAD_DRILL_QUICK=3
DISCOVERY_GITHUB_MAX_THREAD_DRILL_DEFAULT=5
DISCOVERY_GITHUB_MAX_THREAD_DRILL_DEEP=8
DISCOVERY_GITHUB_MAX_COMMENTS_PER_THREAD=20
DISCOVERY_GITHUB_MAX_COMMENTS_TOTAL=120
DISCOVERY_GITHUB_MAX_RELEASES_PER_REPO=5
DISCOVERY_GITHUB_MAX_ANON_SEARCH_REQUESTS=6
DISCOVERY_GITHUB_MAX_ANON_CORE_REQUESTS=24
DISCOVERY_GITHUB_MAX_AUTH_SEARCH_REQUESTS=20
DISCOVERY_GITHUB_MAX_AUTH_CORE_REQUESTS=100
DISCOVERY_GITHUB_API_CONCURRENCY=1
DISCOVERY_GITHUB_DISCUSSIONS_ENABLED=false
DISCOVERY_GITHUB_PUBLIC_ONLY=true
DISCOVERY_GITHUB_ALLOW_GH_CLI_TOKEN=false
```

The implementation uses one versioned depth policy:

```text
quick   15 discovery / 5 repositories / 3 drill / 10 comments-thread / 3 releases-repo
default 30 discovery / 8 repositories / 5 drill / 15 comments-thread / 5 releases-repo
deep    60 discovery / 15 repositories / 8 drill / 20 comments-thread / 5 releases-repo
```

Explicit configuration can only reduce those effective per-depth ceilings.

## GitHub API behavior

The source family uses one GitHub client on top of Project A's existing bounded HTTP primitive. Requests include the configured API version and standard JSON media type. REST discovery/detail endpoints are GET-only. The optional Discussions lane uses one authenticated GraphQL POST containing a read-only `query`, never a mutation.

C1-J.3 uses:

```text
/search/repositories
/search/issues
/repos/{owner}/{repo}
/repos/{owner}/{repo}/issues/{number}
/repos/{owner}/{repo}/issues/{number}/comments
/repos/{owner}/{repo}/pulls/{number}
/repos/{owner}/{repo}/pulls/{number}/comments
/repos/{owner}/{repo}/pulls/{number}/reviews
/repos/{owner}/{repo}/releases
/rate_limit
/graphql   (optional public Discussions only)
```

No PR diff/patch endpoint, code endpoint, archive endpoint, asset download, or write endpoint is used.

## Rate-limit manager

GitHub request accounting is resource-aware. The client records safe snapshots from:

```text
x-ratelimit-limit
x-ratelimit-remaining
x-ratelimit-used
x-ratelimit-reset
x-ratelimit-resource
retry-after
```

Search and core requests use separate configured caps. The default API concurrency is one. A `403` or `429` with `Retry-After`, or a primary limit with a known reset time, may wait once only when the delay is within the configured run budget and never more than 60 seconds. Otherwise the lane is marked rate-limited and stopped while already-valid evidence is preserved.

The same canonical method/URL/body/access-mode request is deduplicated per run. `GET /rate_limit` is used by Provider Doctor as a diagnostic probe and is not counted against the source family's configured core-request cap.

## Query planning and sanitation

Mission text never becomes raw GitHub search syntax. The versioned sanitizer removes reserved qualifiers before constructing controlled queries:

```text
created:
updated:
repo:
user:
org:
is:
type:
state:
label:
sort:
stars:
forks:
language:
```

If nothing semantic remains, the query is rejected with `GITHUB_QUERY_EMPTY_AFTER_SANITIZATION` instead of becoming site-wide discovery.

The deterministic query planner selects at most four default queries and eight hard maximum. It supports general, bug, feature-demand, integration, implementation-difficulty, migration, alternative, performance, security, dependency, breaking-change, release-activity, and adoption intents. `created` is used for newly created evidence; `updated` is used for current/monitoring-style activity. Exact local timestamps are checked after normalization regardless of upstream search filtering.

A source-safety check runs before GitHub provider execution. Missions classified by the C1-J.3 source policy as seeking restricted dangerous-content navigation do not produce GitHub queries.

## Repository planning and discovery

Repository targets are selected in this order:

1. explicit `github.com/owner/repo` mission URLs;
2. explicit `owner/repo` mission subjects;
3. existing broad-web GitHub results;
4. repositories surfaced by issue/PR discovery;
5. bounded repository search.

No random slug guessing is used. Explicit public repositories receive bounded repository-scoped issue/PR discovery before broader queries when the search budget permits.

Repository collection preserves source-native ID, owner/name, description, language, topics, fork/archived/disabled state, stars, forks, subscribers when defined, open issue count, dates, and bounded published releases. Stars/forks are observations only and never market-demand or purchase-intent claims.

## Issue and pull-request discovery

`GET /search/issues` is used for both issues and pull requests. C1-J.3 independently requests `is:issue` and `is:pr` lanes and still detects the source-native pull-request marker rather than trusting query intent alone.

Threads can also be seeded from an existing broad-web GitHub issue/PR URL, but they are not persisted or drilled until the repository is independently verified public through GitHub metadata.

Thread deduplication uses repository + thread kind + native number, then preserves all query/adapter provenance. Exact date filtering and local relevance scoring happen after normalization.

## Relevance and bounded drill

Local ordering is mission-relevance first. Reactions, comments, and freshness contribute only bounded bonuses; forks receive a relevance penalty unless the mission explicitly makes them relevant. A very popular unrelated item therefore cannot outrank a strongly relevant low-engagement item merely because of engagement.

Only the strongest 3/5/8 threads are drilled by quick/default/deep policy. Discovery evidence beyond that remains visible in artifacts without triggering unbounded detail/comment requests.

## Issue/PR detail and comments

Drilled issues use the issue-detail endpoint. Drilled pull requests use the pull-request detail endpoint and preserve open/closed/merged/draft state plus public base/head repository names when available. C1-J.3 never fetches full PR diffs or patches.

Issue/PR conversation comments use the issue-comment endpoint. Pull requests additionally use bounded review comments and, when room remains, bounded review bodies. Review-comment path/line/start-line/reply metadata is carried in `developer_comment_metadata.v1`; source `diff_hunk` text is deliberately discarded.

GitHub usernames and author-association values remain source attribution only. `OWNER`, `MEMBER`, `COLLABORATOR`, and similar values may cautiously affect evidence confidence but never become employment, buying-authority, budget, identity, or contact claims.

## Releases

Published release metadata is bounded to at most five releases per selected repository. Drafts are excluded. Prereleases remain labeled. C1-J.3 may preserve release tag/name/date/body excerpt/asset count/known download-count metadata, but it never downloads or executes release assets.

A release in the requested temporal window may produce a descriptive `release_activity` signal. It is not called growth or acceleration.

## Optional Discussions

`DISCOVERY_GITHUB_DISCUSSIONS_ENABLED=false` by default. When explicitly enabled and a Project A token is configured, a bounded GraphQL read query retrieves public repository discussions and up to a small comment sample. Discussions reuse universal `thread.v1` and `comment_collection.v1` plus developer metadata companions.

Missing authentication, disabled configuration, permission failure, or GraphQL failure never blocks normal public GitHub REST intelligence.

## Deterministic developer signals

`developer_signals.v1` is rule-based and versioned. Current signal families are:

```text
bug_pain
feature_demand
integration_problem
implementation_difficulty
migration_signal
alternative_search
performance_problem
security_problem
dependency_problem
breaking_change
maintenance_inactivity_possible
release_activity
technology_adoption_possible
```

Rules use source labels as supporting evidence, not absolute truth. They track independent threads, repositories, and authors separately. Repeated comments in one issue do not become independent issues; forks do not become independent upstream projects.

Explicit negative language suppresses false positives such as `not broken`, `not migrating`, `performance is fine`, and `no alternative needed`. Issue-template placeholders such as `Describe the bug` do not count by themselves. Code/stack-trace-heavy evidence receives a confidence penalty.

Security evidence remains high-level problem classification. C1-J.3 does not generate exploitation instructions or execute source material.

## Telemetry and failures

`developer_source_run_telemetry.v1` records safe aggregate counts, attempt outcomes, access category, rate-limit snapshots, rate-limit events, private-resource rejections, and zero paid use. It does not record secrets, complete headers, raw API responses, private data, or issue/comment bodies.

Zero-result responses remain `zero_results`. Transport/schema/auth/rate failures remain failures. A failed search lane does not erase a successful repository lane; failed comments do not erase a valid thread; failed releases do not erase a valid repository. `GITHUB_ALL_PUBLIC_ROUTES_FAILED` is reserved for a run with no usable GitHub evidence after bounded route failures.

## Provider Doctor

Config mode performs no network I/O and reports:

- all GitHub adapter registrations;
- API version/depth/budget configuration;
- public-only/read-only policy;
- token presence as configured/missing, never its value;
- optional Discussions authentication state.

Live mode performs a bounded `/rate_limit` request plus one known safe public repository metadata probe. It deliberately does not burn a GitHub search request by default.

## CLI

Example:

```bash
pnpm discover examples/video-editing-live.json \
  --provider-mode live_search \
  --provider-policy free_only \
  --source-adapter-mode selected_sources \
  --source-families developer \
  --github-depth default
```

Combinations such as `hiring,community,developer` are supported. Non-secret overrides are available for GitHub depth, maximum queries, maximum repositories, and maximum drill threads. There is no token CLI argument.

## Validation and security

The developer artifact validator enforces deterministic IDs/digests, request-ID coherence, companion references, public GitHub URLs, public repository identity, manifest membership, no orphan thread/comment/signal references, bounded content, consistent independence counts, reconciled telemetry totals, and `paidRequests=0` / `paidCredits=0`.

Imported objects are recursively rejected when field names attempt to carry authorization/token/password/private-repository/raw-header/cookie/environment/email/commit-email/access-token/refresh-token material.

## Verification expectations

Default tests use mocked GitHub responses only. Live network tests are separately gated:

```text
RUN_LIVE_GITHUB_TESTS=1 pnpm test:live:github
```

Optional live controls:

```text
DISCOVERY_TEST_GITHUB_REPOSITORY=microsoft/TypeScript
DISCOVERY_TEST_GITHUB_QUERY=TypeScript compiler
DISCOVERY_GITHUB_TOKEN=<Project A secret configuration only>
```

The release gate requires format, zero-warning lint, strict TypeScript, full tests, build, Provider Doctor, prior provider/extraction/structured/hiring/Reddit regressions, bounded GitHub live evidence, secret/private/write scans, commit/push/SHA verification, and a clean tree.

Latest C1-J.3 release proof on 2026-08-08: the full aggregate Project A gate passed with 588 tests and 26 intentionally gated skips; the anonymous GitHub live suite passed 4/4 against public GitHub with one public repository, issue/PR search and bounded comment/review drill, release metadata without any asset download request, and an end-to-end mission path reporting zero paid requests and zero paid credits. Provider Doctor confirmed no Project A GitHub token was configured in this environment, so live authenticated-free evidence was not fabricated; authenticated-free behavior, bad-token fallback, and auth-required Discussions are covered by controlled tests.
