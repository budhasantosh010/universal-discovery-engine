# C1-J.5 Universal Specialized Source Intelligence — Project A

## Status and corrected family boundary

Implemented on `feature/c1-j4-j5-video-specialized-intelligence` as the opt-in top-level source family **`specialized`**.

C1-J.5 does **not** add a top-level `research` source family. Research is one possible specialist signal/source type inside specialized packs. Technology/AI is Pack #1 of the universal framework, not the definition of the framework.

The executable source-family set after C1-J.5 is:

```text
hiring | community | developer | video | specialized
```

`discovery_request.v1` remains frozen. Industry/sub-industry/geography/specialist-signal routing that is not explicitly represented in that frozen request is captured in the companion `specialized_source_context.v1`.

## Architecture

```text
discovery_request.v1 (frozen)
        ↓
specialized_source_context.v1
        ↓
trusted specialized registry + pack selection
        ↓
coverage/gap analysis
        ↓
optional bounded dynamic source discovery
        ↓
specialized_source_candidates.v1
        ↓
specialized_source_plan.v1
        ↓
allowlisted dedicated adapters
  OR trusted generic site/feed/page routes
        ↓
specialized_findings.v1
        ↓
specialized_signals.v1
        ↓
specialized_source_run_telemetry.v1
```

Every artifact is deterministic, validated, cross-linked, and carries public/untrusted provenance. Paid requests and paid credits are zero in this source family.

## Specialized context

`specialized_source_context.v1` deterministically derives bounded routing context from the frozen request:

- extensible industry IDs;
- sub-industry hints;
- request geography;
- desired specialist signals;
- entity hints;
- language preferences;
- derivation/version metadata;
- explicit limitations.

Seeded classifiers cover technology/AI/software plus common business/regulated industries such as human resources, healthcare, construction, finance, legal, real estate, cybersecurity, manufacturing, logistics, hospitality, education, retail/e-commerce, energy, telecom, automotive, professional services, government, and agriculture. Unmatched missions remain `other` rather than being forced into Technology/AI.

The context is routing evidence only. It does not modify `discovery_request.v1` and does not claim a classification is universally correct.

## Trusted registry and packs

The specialized source registry is separate from the existing adapter capability registry. The capability registry answers “what executable adapter capabilities exist?” The specialized registry answers “which industries/signals/geographies should consider which source descriptors and routes?”

The repository-owned Tech/AI descriptor is data-only:

```text
src/source-adapters/specialized/packs/tech-ai.v1.json
```

Registry/overlay behavior is strict:

- repository registry is schema validated and canonically digested;
- optional operator overlay is local data, also schema validated;
- duplicate/broken references are rejected;
- a dedicated adapter ID must exist in the hard executable allowlist;
- source text cannot register a new adapter;
- runtime-discovered candidates are per-run only and are never silently promoted to the trusted registry;
- trusted generic feed URLs must remain on a declared source registrable domain.

The dedicated-adapter allowlist for C1-J.5 is exactly:

```text
arxiv_public_api
techmeme_public_archive
digg_ai_clusters
```

## Coverage and dynamic source discovery

Known-pack/source selection uses versioned deterministic scoring over mission industry, desired signals, geography, authority, freshness, structure, accessibility, and source diversity. Coverage is signal-specific, so one strong source cannot hide an uncovered high-importance signal.

When coverage is insufficient and dynamic discovery is enabled, the planner produces a small bounded set of gap-specific search queries such as regulator/professional-body/procurement/research/trade-publication searches. The existing Provider Router/policy layer performs those web searches; C1-J.5 does not create a hidden second search provider stack.

Dynamic candidate evaluation groups results by registrable domain, excludes known generic platform/directory domains, safely probes at most the configured candidate/page budget, and scores evidence locally. A dynamic candidate remains an untrusted, per-run source candidate.

## Critical content-to-fetch boundary

Downloaded page content is never allowed to become executable configuration, shell arguments, provider credentials, registry entries, or arbitrary follow-up URLs.

In particular, page-discovered `<link rel="alternate">` feed URLs may be observed as untrusted page metadata but **cannot** create a `generic_feed` fetch route. Generic feed execution is permitted only when the trusted registry/operator overlay declared a concrete feed URL and registry validation proved its registrable domain matches the declared source.

This preserves the rule that hostile page text cannot instruct the engine to fetch an attacker-selected URL.

## Generic specialist executor

The generic route family reuses Project A's existing SSRF-safe public connector, DNS/IP policy, redirect validation, robots policy, content limits, challenge/login detection, inert HTML parsing, and structured metadata extraction.

Supported generic routes are:

- `generic_site_search`: bounded `site:<domain>` discovery through the existing Provider Router;
- `generic_feed`: bounded trusted-registry RSS/Atom retrieval and inert XML parsing;
- `generic_page_extraction`: bounded same-domain safe public-page extraction.

RSS/Atom parsing rejects DTD/entity declarations, bounds items/summary text, applies local temporal checks, and keeps all content `untrusted_public_content`.

Candidate probes and later page extraction share one global `maximumTotalPages` budget and are both represented in telemetry.

## Tech/AI Pack #1

Pack `tech_ai` covers technology/artificial-intelligence/software missions and currently includes:

### arXiv

`arxiv_public_api` uses the public `https://export.arxiv.org/api/query` Atom API with bounded OR phrase queries, result caps, response-size limits, request pacing, deterministic normalization, exact temporal checks, and zero authentication/paid use.

Research papers are research evidence only. One paper is never treated as proof of market demand, buyer intent, product adoption, or scientific consensus.

Optional PDF drill is a separately injected bounded enrichment route. Its budget maps the frozen answer completeness target to quick/default/deep ceilings; no arbitrary document following occurs.

### Techmeme

`techmeme_public_archive` uses a bounded public archive route when available and may fall back to the generic public Techmeme site-search/page route. It never treats multiple links in one Techmeme cluster as automatically independent evidence.

Challenges/rate limits/access failures degrade safely. No login, cookies, proxy rotation, browser automation, or challenge bypass is attempted.

### Digg AI

`digg_ai_clusters` is optional. It runs only if an operator separately installed a compatible `digg-pp-cli` with a proven machine-readable search interface. The same hardened no-shell/fixed-argument/bounded-output/process-tree-kill helper used by J.4 is reused.

If the binary is absent or incompatible, the state is `dependency_missing`. C1-J.5 never installs, upgrades, downloads, or invokes arbitrary binaries at runtime. Pack operation continues through the other viable routes.

## Signals and identity limits

`specialized_signals.v1` emits cautious deterministic specialist observations with source/finding provenance, confidence, relevance, corroboration/independence evidence, and limitations. Signal type semantics remain source-specific and do not automatically become buyer intent, budget, demand, growth, or market-size claims.

Authors, organizations, publishers, and account names remain source attribution. C1-J.5 does not enrich people, identify buyers/contacts, infer email/phone data, map identities across platforms, or perform outreach.

## Provider Doctor

C1-J.5 registers three specialized capabilities in the ordinary adapter capability registry:

- `arxiv_public_api`
- `techmeme_public_archive`
- `digg_ai_clusters`

Configuration Doctor validates their enabled/dependency state without paid usage. Live Doctor performs one bounded arXiv public Atom probe, one bounded Techmeme public reachability probe, and one local Digg capability check. Missing optional Digg remains an expected dependency state and never blocks arXiv/Techmeme.

## Verification

The release includes controlled tests for:

- frozen-request preservation;
- Tech/AI pack selection and non-tech non-selection;
- extensible context classification;
- coverage gaps and bounded dynamic discovery queries;
- registry digest/tamper protection;
- unknown dedicated-adapter rejection;
- trusted feed domain enforcement;
- platform/directory candidate exclusion;
- dynamic candidate scoring;
- page-derived feed non-following;
- inert RSS/Atom parsing and DTD/entity rejection;
- arXiv normalization and XML hardening;
- optional Digg missing-binary behavior;
- cross-linked artifact chain and zero-paid telemetry;
- CLI family semantics (`specialized` accepted, `research` rejected);
- Provider Doctor behavior;
- global page-budget accounting.

Real release proofs:

```powershell
pnpm test:live:specialized
```

The two tests prove:

1. a Technology/AI mission selects Pack #1 and retrieves a real public arXiv research record with zero paid usage;
2. a non-technology UK HR/employment-compliance mission does not select Tech/AI, dynamically classifies `gov.uk`, and safely probes a real official GOV.UK source using the shared public-fetch/robots/SSRF boundary with zero paid usage.

Final live Provider Doctor reported arXiv and Techmeme healthy and optional Digg `dependency_missing`.

## Scope stop

C1-J.5 ends at universal specialist-source planning/retrieval/evidence/signals. It does not add a `research` family, monitoring, outreach, contact enrichment, arbitrary crawling, arbitrary adapters, runtime installs, browser automation, anti-bot bypasses, or C1-JF/later milestones.
