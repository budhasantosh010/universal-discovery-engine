# C1-J.4 YouTube Video & Transcript Intelligence — Project A

## Status

Implemented on `feature/c1-j4-j5-video-specialized-intelligence` as the opt-in `video` source family. C1-J.4 preserves the frozen `discovery_request.v1` and universal `transcript.v1` contracts and adds video-specific companion artifacts instead of changing frozen contracts.

## Product boundary

C1-J.4 is public, read-only, metadata/text-only YouTube intelligence. It performs bounded public search, metadata inspection, subtitle/caption discovery, transcript normalization, and optional bounded public comment retrieval. It does not download audio or video media, use cookies, browser profiles, proxy rotation, login automation, CAPTCHA/challenge bypass, restricted-content bypass, account state, writes, subscriptions, likes, comments, outreach, monitoring, or contact enrichment.

All titles, descriptions, transcript text, comments, channel names, and author handles are `untrusted_public_content`. They are evidence only and never become configuration, shell input, executable commands, provider credentials, buyer identities, or contact identities.

## Artifact family

```text
discovery_request.v1
        ↓
video_source_plan.v1
        ↓
video_collection.v1
        ↓
transcript_manifest.v1
  + transcript.v1 files
        ↓
video_comment_manifest.v1
  + bounded video comment collections
        ↓
video_signals.v1
        ↓
video_source_run_telemetry.v1
```

`transcript.v1` remains the frozen universal transcript contract. YouTube-specific selection/provenance belongs in the video plan/collection/manifest companions.

## External-process security

C1-J.4 introduced a reusable external-process primitive under `src/source-adapters/process/`. The yt-dlp adapter uses:

- `shell: false`;
- fixed argument arrays rather than interpolated shell strings;
- bounded stdout/stderr;
- explicit operation timeouts;
- AbortSignal cancellation;
- complete child-process-tree termination on Windows;
- an allowlisted executable lookup;
- no runtime package installation.

Every yt-dlp operation explicitly uses `--ignore-config` and `--no-cookies`, preventing operator/user config files or browser-cookie state from silently widening the product boundary. No media-format, audio extraction, or media download flags are used.

The release environment was proven with separately installed yt-dlp `2026.03.17`. A missing/incompatible binary is an honest dependency state; discovery never installs or upgrades it.

## Query, metadata, and temporal handling

Video queries are deterministic, mission-derived, bounded, normalized, and passed as one yt-dlp search argument. Search candidates are locally deduplicated by native YouTube video ID and scored mission-relevance first. Engagement and freshness are bounded bonuses rather than substitutes for semantic relevance.

Metadata normalization preserves bounded public fields such as title, channel attribution, dates, duration, counts, availability, live status, descriptions, and subtitle availability. Private/member/premium/unavailable states are not bypassed. Exact local temporal checks remain authoritative even when upstream discovery is approximate.

## Transcript handling

C1-J.4 prefers available human subtitles and can use automatic captions when human captions are absent. Subtitle downloads are text-only temporary files. The VTT parser:

- parses timestamps deterministically;
- strips VTT control/header text;
- normalizes whitespace and markup inertly;
- bounds segment count and transcript characters;
- removes progressive auto-caption duplication where successive cues repeat growing prefixes;
- records whether a transcript was auto-generated;
- deletes temporary subtitle bytes on every outcome.

Automatic captions are explicitly lower-confidence evidence than human captions. Transcript text cannot initiate secondary fetches or execute instructions.

## Comments and signals

Public video comments are optional and bounded by configured video-count, per-video, and total-comment ceilings. Missing/disabled comments do not invalidate usable video/transcript evidence.

`video_signals.v1` applies deterministic cautious rules over transcript/comment evidence. Signals retain video/segment/comment provenance, mission relevance, confidence, limitations, and independence information. A source-native author/channel handle remains attribution only; it is never a buyer/contact/person enrichment result.

## Configuration

Important environment controls include:

```text
DISCOVERY_YOUTUBE_ENABLED=true
DISCOVERY_YOUTUBE_DEPTH=default
DISCOVERY_YOUTUBE_MAX_QUERIES=4
DISCOVERY_YOUTUBE_SEARCH_RESULTS_QUICK=5
DISCOVERY_YOUTUBE_SEARCH_RESULTS_DEFAULT=10
DISCOVERY_YOUTUBE_SEARCH_RESULTS_DEEP=20
DISCOVERY_YOUTUBE_MAX_METADATA_DETAILS=12
DISCOVERY_YOUTUBE_TRANSCRIPT_DRILL_QUICK=2
DISCOVERY_YOUTUBE_TRANSCRIPT_DRILL_DEFAULT=4
DISCOVERY_YOUTUBE_TRANSCRIPT_DRILL_DEEP=8
DISCOVERY_YOUTUBE_COMMENTS_ENABLED=true
DISCOVERY_YOUTUBE_MAX_COMMENT_VIDEOS=3
DISCOVERY_YOUTUBE_MAX_COMMENTS_PER_VIDEO=20
DISCOVERY_YOUTUBE_MAX_COMMENTS_TOTAL=50
DISCOVERY_YOUTUBE_SUBTITLE_LANGUAGES=en
```

All configured budgets have hard parser ceilings. The public configuration fingerprint includes non-secret YouTube policy values only.

## Provider Doctor

Provider Doctor exposes five C1-J.4 capabilities:

- `youtube_search_ytdlp`
- `youtube_video_metadata_ytdlp`
- `youtube_subtitle_discovery_ytdlp`
- `youtube_transcript_ytdlp`
- `youtube_comments_ytdlp`

Configuration-only Doctor validates the local dependency without network activity. `--live` performs one bounded search/metadata/subtitle-availability probe. Challenges, rate limits, restricted content, timeouts, missing binary, and incompatible versions become explicit safe states; Doctor never adds cookies, proxies, or bypasses.

## Verification

Final Project A release gates include:

- full `pnpm check`;
- controlled external-process timeout/cancellation/output-cap tests;
- CLI atomic sidecar tests;
- Provider Doctor tests;
- no-media/no-cookie/no-shell/runtime-install scans;
- temporary subtitle cleanup audit;
- `pnpm test:live:youtube` against real public YouTube.

The final live proof performed bounded public search, metadata retrieval, and real automatic-caption transcript extraction with zero paid requests/credits and no media download.

## Scope stop

C1-J.4 ends at public YouTube video/transcript/comment intelligence. It does not authorize media downloading/editing, account automation, creator outreach, monitoring, contact enrichment, or later milestones.
