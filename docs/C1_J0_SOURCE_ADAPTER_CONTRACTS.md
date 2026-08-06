# C1-J.0 Universal Source-Adapter Contracts

C1-J.0 introduces a source-family boundary above search, extraction, and structured parsing without changing any frozen C1-HF, C1-I, or C1-I.5 artifact.

## Canonical contracts

Project A owns these versioned contracts:

- `SourceAccessCategoryV1`: `keyless_free`, `authenticated_free`, `paid`, `manual`, or `fixture`.
- `SourceAdapterCapabilityV1`: one registry-owned capability record per adapter.
- `EngagementSignalsV1`: optional source-native attention metrics; missing values remain absent.
- `thread.v1`, `comment_collection.v1`, and `transcript.v1`: frozen future companion contracts only. C1-J.1 does not execute community, developer, or video retrieval.
- `source_target_plan.v1`, `job_collection.v1`, `hiring_signals.v1`, and `source_adapter_run_telemetry.v1`: executable hiring companion artifacts.

Project B must independently snapshot and validate the executable artifact schemas. The repositories do not share a runtime package dependency.

## Source access policy

`keyless_free` adapters need no token. `authenticated_free` adapters may run under `free_only` only when their secret was configured before the run and no metered credit is consumed. `paid` adapters remain blocked under `free_only`. `manual` sources are never executed automatically. `fixture` sources run only in fixture mode.

Authentication is never requested interactively during a discovery run. Secrets never enter CLI arguments, exchange artifacts, telemetry, logs, doctor output, or public configuration fingerprints.

## Capability registry

All adapter metadata lives in `src/source-adapters/registry/source-adapter-registry.ts`:

- adapter/version identifiers
- source family and access category
- source zones and search methods
- pagination/detail/engagement capabilities
- authentication keys by name only
- request/page/item limits
- risk level
- doctor checks
- limitations

Provider implementations do not redefine these capabilities.

## Validation and safety

The contracts reject duplicate identifiers, comment parent cycles, transcript ordering errors, invalid time bounds, private/local URLs, raw HTML, headers, cookies, authorization data, environments, API keys, candidate/applicant/resume fields, impossible totals, orphan references, and digest mismatches.

All public source content remains `untrusted_public_content`. Engagement indicates attention, not correctness, and source-native metrics are not compared as if they used a common scale.

## Scope boundary

C1-J.0 does not implement Reddit, GitHub, YouTube, transcripts, comments, candidate data, applications, contacts, outreach, monitoring, or recursive expansion. The future contracts exist so those milestones can add adapters without changing the universal boundary.
