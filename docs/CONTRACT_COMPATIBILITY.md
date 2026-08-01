# Contract compatibility

## Canonical history

- Canonical V1 source: Cluvvi `docs/SEARCH_RESULTS_V1_CONTRACT.md`
- Source branch: `feature/c1-0-discovery-architecture-freeze`
- Source commit: `c4e7b3567159bff23f621e80c3f24b1ff283d3db`
- Earlier frozen contract: `search_results.v1`, schema `1.0`
- Expanded universal contract: `search_results.v2`, schema `2.0`

## Decision

`search_results.v1` remains unchanged as the earlier basic bridge contract.

`search_results.v2` is the expanded universal discovery-run contract. It is not backward-compatible with V1 because V2 adds required request identity, discovery goal, domain-pack context, semantic plan fields, source-zone/search-method provenance, and a structured coverage report.

This repository implements `SearchResultsArtifactV2` and `NormalizedDiscoveryResultV2` only for runtime output. It does not reinterpret V1 and does not implement a V1-to-V2 adapter.

## Reserved adapter boundary

A future explicit compatibility package may translate validated V1 into V2 when a canonical mapping is approved. Until then, callers must validate and handle V1 and V2 separately.

## Phase A compatibility status

**Project A validation: PASS.**

Project A validates and serializes `search_results.v2` through `SearchResultsArtifactV2Schema`. The deterministic artifact `fixtures/video-editing.search-results.v2.json` is the canonical fixture for the later compatibility gate.

**Project B validation: PENDING.**

Project B will independently implement the same V2 runtime schema after the C1-0.1 documentation amendment, validate the exact fixture artifact without permanent cross-repository coupling, and prove Evidence Engine consumption. Frozen V1 remains separately valid and unchanged.
