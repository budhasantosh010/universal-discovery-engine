# C1-J.1 Public Hiring Intelligence

C1-J.1 adds a read-only, opt-in `hiring` source family after search, frontier, extraction, and structured parsing.

```text
discovery_request.v1
→ search_results.v2
→ optional C1-I/C1-I.5 artifacts
→ source_target_plan.v1
→ validated public careers/ATS sources
→ job_collection.v1
→ hiring_signals.v1
→ source_adapter_run_telemetry.v1
```

## Supported public sources

| Adapter              | Access             | Boundary                                                                         |
| -------------------- | ------------------ | -------------------------------------------------------------------------------- |
| Greenhouse           | keyless free       | Public Job Board GET endpoint with `content=true`                                |
| Ashby                | keyless free       | Public job-board posting endpoint; listed jobs only                              |
| Lever                | keyless free       | Public Postings API, global/EU, bounded pagination                               |
| Workable             | keyless free       | Public account jobs endpoint only; private SPI excluded                          |
| SmartRecruiters      | authenticated free | Optional Posting API; missing auth becomes `auth_missing` and fallbacks continue |
| JobPosting JSON-LD   | keyless free       | Existing extracted JSON-LD only; no unnecessary refetch                          |
| Generic careers page | keyless free       | Conservative two-signal card/link interpretation                                 |

No adapter calls candidate, application-submission, employee, recruiter, private ATS, login, CAPTCHA, or browser-automation endpoints.

## Targeting and relationship validation

Targets are produced deterministically from mission hints, official search results, Organization and JobPosting JSON-LD, extracted official metadata, structured links, careers URLs, and known public ATS URLs. Generic directories, job aggregators, recruiting-agency client listings, social profiles, redirect pages, and unverified slug guesses are rejected or kept below the execution threshold.

Careers discovery uses this bounded ladder:

1. Existing search results.
2. Structured links from validated official pages.
3. Existing Organization/JobPosting data.
4. At most the configured conventional official-domain paths.
5. At most two provider-routed free-web queries when unresolved.
6. Board/company relationship validation.
7. Configured per-target board cap.

Strong relationship evidence includes an official-site link, same registrable domain, matching board metadata, or matching JobPosting hiring organization. Slug or search-title evidence alone is weak.

## Normalized jobs

`job_collection.v1` stores active public postings only. It preserves provider and board provenance, company, title, bounded inert description text, department/team/function, role family, seniority, employment/workplace type, locations, public compensation, dates, explicit technology and skill mentions, public source/application links, content hashes, and limitations.

Raw provider HTML is never persisted. Descriptions are sanitized and bounded. Compensation is never estimated. Missing values remain absent.

Deduplication uses provider-native ID, canonical job URL, canonical application URL, company/title/location/description identity, and finally a conservative similarity check. Different locations, departments, requisitions, intern/senior variants, and otherwise distinct roles remain separate. Merged jobs preserve all provenance and field conflicts.

## Deterministic analysis

Versioned modules classify role family, seniority, and explicit named technologies. Ambiguous words such as `Go` are accepted only with programming context. Hiring signals use deterministic rules for leadership hiring, department concentration, data/AI or security investment possible, sales/marketing/operations/customer-success capacity buildout possible, repeated technology demand, geographic hiring spread, remote hiring pattern, possible function development, and high current posting volume.

Confidence combines source relationship quality, provider quality, supporting-job count, seniority, date quality, independent-board corroboration, missing-date penalties, generic-page penalties, and low relationship penalties. It is clamped to 0–1.

Signal wording is deliberately non-definitive. Public hiring does not prove budget, expansion, vendor replacement, approved projects, or purchase intent. Historical change is not claimed until a monitoring milestone exists.

## Partial failure

One provider or board may fail while others and fallbacks continue. SmartRecruiters without a key reports `auth_missing`. A successful zero-job board is distinguished from a failed provider. JSON-LD or generic careers evidence may produce a valid partial collection when ATS APIs fail. If every validated hiring source fails, the hiring stage reports `HIRING_ALL_SOURCES_FAILED` while earlier artifacts remain valid for same-run repair/resume.

## Configuration

The default is off:

```env
DISCOVERY_SOURCE_ADAPTER_MODE=none
DISCOVERY_SOURCE_FAMILIES=
```

To enable hiring, select `selected_sources` and the `hiring` family, then use the bounded target/board/job/query/concurrency/description settings documented in `.env.example`. `DISCOVERY_SMARTRECRUITERS_API_KEY` is read only by Project A from ignored local configuration.

## Live provider verification

The provider-level live suite is opt-in and never runs during ordinary tests:

```powershell
$env:RUN_LIVE_HIRING_PROVIDER_TESTS = "1"
$env:DISCOVERY_TEST_GREENHOUSE_BOARD = "<reviewed-public-board>"
$env:DISCOVERY_TEST_ASHBY_BOARD = "<reviewed-public-board>"
$env:DISCOVERY_TEST_LEVER_SITE = "<reviewed-public-site>"
$env:DISCOVERY_TEST_LEVER_REGION = "global" # or eu
$env:DISCOVERY_TEST_WORKABLE_SUBDOMAIN = "<reviewed-public-account>"
pnpm test:live:hiring
```

SmartRecruiters runs only when both `DISCOVERY_TEST_SMARTRECRUITERS_COMPANY` and the ignored local `DISCOVERY_SMARTRECRUITERS_API_KEY` are present. The test never prints either value. Public provider responses remain bounded by the normal adapter schemas, job limits, timeouts, and response-size limits.

## Provider Doctor

Configuration mode validates registry completeness, limits, schema/version registration, URL templates, taxonomy/rule versions, and whether SmartRecruiters authentication is present without printing it. Live mode accepts only an operator-reviewed public target fixture through `--hiring-targets`; it never guesses arbitrary companies.
