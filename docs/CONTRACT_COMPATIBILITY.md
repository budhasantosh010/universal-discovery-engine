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

Project B independently implements the same V2 runtime schema and consumes Project A through a versioned process/file JSON bridge rather than a permanent source dependency. Frozen V1 remains separately valid and unchanged.

## C1-J.4 / C1-J.5 companion-contract status

C1-J.4 keeps `discovery_request.v1` and universal `transcript.v1` frozen. YouTube-specific planning, collection, manifest, signal, and telemetry fields live in new companion artifacts:

```text
video_source_plan.v1
video_collection.v1
transcript_manifest.v1
video_comment_manifest.v1
video_signals.v1
video_source_run_telemetry.v1
```

C1-J.5 also keeps `discovery_request.v1` frozen. Mission-derived specialist routing is represented by the new companion `specialized_source_context.v1`; the remainder of the artifact family is:

```text
specialized_source_registry.v1
specialized_source_candidates.v1
specialized_source_plan.v1
specialized_findings.v1
specialized_signals.v1
specialized_source_run_telemetry.v1
```

The top-level source family is `specialized`. `research` is not a compatibility alias or executable source family. Technology/AI is only a versioned specialized pack.

Project B must independently validate these exact artifact shapes at the bridge boundary, reject missing/invalid companion data stage-by-stage, and remain pinned to an exact released Project A SHA. No Project A runtime source import is part of the compatibility contract.
