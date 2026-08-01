# Architecture

## Purpose

The engine owns discovery infrastructure, not buyer intelligence.

```text
DiscoveryRequestV1
→ request compiler
→ merged domain context
→ relevant Source Atlas entries and available zones
→ structured search plans constrained by the atlas
→ provider selection
→ execution telemetry
→ normalization
→ deterministic dedupe
→ coverage audit
→ SearchResultsArtifactV2
```

## Boundaries

The engine owns request contracts, domain packs, source zones, search methods, provider interfaces, fixture execution, normalization, dedupe, coverage, CLI, examples, and architecture portability benchmarks.

It does not own buyer scoring, identity, contact enrichment, outreach, CRM behavior, Cluvvi UI, or Buyer Maps.

## Design principles

- External inputs and serialized artifacts use runtime validation.
- Internal objects use strict TypeScript types.
- Domain behavior comes from packs, not runner conditionals.
- Providers are replaceable pipes selected by declared capability.
- Clocks and IDs are injectable for deterministic tests.
- Provider failure is isolated and preserved in telemetry and warnings.
- Coverage reports describe searched and skipped zones, never pretend global completeness.
- `raw` is optional provenance and no downstream contract depends on it.
