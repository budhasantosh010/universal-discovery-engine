# C1-I.5 Universal Structured Content Parsing

## Status

C1-I.5 extends the completed C1-I search and extraction pipeline with an opt-in structured-content stage.

```text
discovery_request.v1
→ search providers
→ search_results.v2
→ crawl_frontier.v1
→ extracted_content.v1 + extraction_run_telemetry.v1
→ structured-content router
   ├─ sanitized HTML/XHTML → deterministic GFM
   └─ supported documents → isolated AnyDoc worker → GFM
→ structured_content.v1
→ content_parse_telemetry.v1
```

The search, provider telemetry, provider-policy trace, frontier, basic extracted-content, and extraction telemetry contracts remain frozen. Structured parsing supplements them through two new companion artifacts.

## Runtime control

```text
DISCOVERY_STRUCTURED_CONTENT_MODE=none
DISCOVERY_STRUCTURED_CONTENT_MODE=selected_resources
```

`none` is the default. It preserves the completed C1-I behavior exactly.

`selected_resources` requires:

```text
DISCOVERY_EXTRACTION_MODE=selected_public_pages
```

The structured stage has its own fingerprint, budgets, parser versions, artifacts, and failure boundary. It can be retried without repeating successful search or basic extraction.

## AnyDoc dependency

```text
Package: @firecrawl/anydoc
Version: 0.1.6, exact pin
License: MIT
Node support: >=20
Project runtime: Node >=24
Windows native target: @firecrawl/anydoc-win32-x64-msvc@0.1.6
```

The package and native target are pinned in `package.json` and `pnpm-lock.yaml`. The repository includes only small synthetic or MIT-licensed test fixtures with attribution.

AnyDoc exposes a normalized block model for headings, lists, tables, links, notes, and asset bytes for supported office/open-document formats. PDF conversion returns Markdown directly. The Node model does not expose stable page, slide, or sheet locators for every format, so C1-I.5 does not invent them.

## Supported resource kinds

```text
HTML/XHTML
PDF
DOC and DOCX/DOCM-compatible packages
PPT and PPTX/PPTM-compatible packages
XLS and XLSX/XLSM-compatible packages
ODT
ODS
ODP
RTF
EPUB
CSV with a trusted type or filename hint
```

Macro-enabled containers are parsed as inert document packages. The engine never loads Microsoft Office or LibreOffice, executes macros, activates OLE objects, recalculates formulas, follows workbook links, or runs embedded scripts.

## Content routing

Routing uses one deterministic decision order:

```text
1. Download through the existing SSRF-safe connector.
2. Inspect bounded bytes and content signature.
3. Compare the declared Content-Type.
4. Compare Content-Disposition and URL extension hints.
5. Ask AnyDoc for format detection when applicable.
6. Route by the verified format.
```

The engine does not trust an extension alone.

Examples:

```text
application/pdf + HTML challenge body
→ manual_required
→ DOCUMENT_CONTENT_TYPE_MISMATCH

text/html + PDF signature
→ PDF document route
→ declared/detected mismatch limitation

application/octet-stream + verified DOCX package
→ AnyDoc document route
→ generic declared-type limitation

arbitrary text + .csv absent
→ unsupported

text/csv or trusted .csv hint
→ CSV document route
```

Images, audio, video, executables, and unrelated archives remain unsupported.

## Existing network safety remains authoritative

Document downloads use the completed C1-I network path:

```text
public HTTP/HTTPS validation
→ all-address DNS resolution
→ private/link-local/metadata/CGNAT rejection
→ DNS pinning
→ Host and TLS SNI preservation
→ actual remote-address verification
→ redirect-by-redirect revalidation
→ robots policy
→ per-domain scheduling
→ cancellation and timeout
→ declared and streamed decompressed-byte limits
```

No second fetch client or private-network override exists.

The default document limit is 20 MiB. Both declared length and streamed post-content-encoding bytes are bounded. Partial oversize inputs are not persisted.

## Isolated parser worker

Untrusted documents are never parsed directly inside the long-lived discovery process.

```text
parent
→ create project-owned per-parse directory
→ write bounded input bytes
→ write request.v1.json
→ spawn fixed Node worker without a shell
→ wait within timeout
→ bound stdout, stderr, and response sidecar
→ validate response.v1.json
→ zero in-memory buffers
→ delete input and sidecars
→ delete parse directory
```

Fixed command arguments are:

```text
node
<fixed worker entry>
--request-file
<generated path>
--response-file
<generated path>
```

Mission text, URL text, document titles, and source content never enter shell syntax or executable names.

The worker environment allowlist contains only operating-system path/temp values plus controlled `NODE_ENV` and `NO_COLOR`. Provider keys, authorization, cookies, and the complete parent environment are not forwarded.

Limits:

```text
stdout: 2 MiB
stderr: 2 MiB
response sidecar: 4 MiB
Markdown hard maximum: 1,000,000 characters
normal parse timeout: 30 seconds
worker concurrency: 1 by default, maximum 2
```

On Windows, timeout or cancellation terminates the complete process tree with the existing safe tree-termination pattern. Tests spawn a real child process and prove it does not survive.

Temporary roots must remain inside the project-owned `outputs` directory. Path traversal and symbolic-link escape are rejected.

## Structured HTML to GFM

C1-I.5 preserves the existing HTML decoder, sanitizer, metadata extraction, main-content selector, JSON-LD extraction, challenge detection, and SSRF boundary.

After sanitization, a deterministic custom serializer preserves:

```text
h1–h6
paragraphs
strong and emphasis
strikethrough
inline code and fenced code
ordered, unordered, nested, and task lists
blockquotes
horizontal rules
simple tables
merged-cell limitations
public links
internal anchors
footnotes where represented
```

It removes or ignores scripts, styles, forms, hidden content, frames, objects, navigation, cookie prompts, and other boilerplate through the existing sanitizer.

Unsafe link schemes and private-network targets are converted to plain text. Links are metadata only and are never fetched.

Raw HTML is never written to normal artifacts.

## Sections and tables

Markdown is normalized into deterministic sections using heading hierarchy and block boundaries.

```text
heading
paragraph
ordered_list
unordered_list
task_list
table
blockquote
code_block
footnotes
unknown
```

When a source exposes no headings, the parser records synthetic block boundaries as a limitation rather than presenting them as source-authored headings.

Table defaults:

```text
maximum tables per resource: 100
maximum rows per table: 2,000
maximum columns per table: 100
maximum cell characters: 10,000
maximum total cells per resource: 100,000
```

When a limit is reached, the earliest bounded rows/cells are retained, headers are preserved where available, and truncation is explicit. Merged cells are represented once; covered positions are not misleadingly duplicated.

Spreadsheet formulas are never evaluated. The parser preserves only content returned by AnyDoc.

## Assets

AnyDoc may expose embedded asset bytes during conversion. The worker may calculate bounded metadata and a SHA-256 hash, then immediately discards the bytes.

Normal artifacts contain only:

```text
media type
filename hint
alt text
byte length
content hash
relationship
persisted: false
limitations
```

Normal artifacts never contain asset bytes, base64, data URLs, local paths, or temporary paths. HTML image URLs are not fetched.

## Quality evaluation

Quality evaluation is deterministic and uses no LLM.

Inputs include:

```text
useful character count
heading/paragraph/list/table counts
blockquote/code/footnote/link/asset counts
repeated-line ratio
control-character ratio
structure signals
parser warnings
truncation
JavaScript/OCR/encryption/malformed flags
```

Scores are bounded from 0 to 1:

```text
structurePreservationScore
textQualityScore
boilerplateScore
completenessScore
```

Completeness is one of:

```text
high
medium
low
none
```

A large file, many slides, or many tables does not automatically imply high quality or stronger buyer evidence.

## OCR, encryption, and malformed content

```text
text-based document with useful output
→ success or partial

image-only/scanned PDF
→ ocr_required
→ requiresOcr: true
→ no OCR provider called

encrypted/password-protected document
→ manual_required
→ no bypass attempt

unsupported document
→ manual_required or failed

malformed or resource-limit document
→ failed with a safe limitation
```

OCR, image understanding, chart interpretation, and paid document parsers are outside this milestone.

## Canonical artifacts

### `structured_content.v1`

Contains:

```text
request/search/frontier/extracted-content references
parser policy and limits
one item per considered resource
GFM Markdown
sections
tables
safe links
footnotes
asset metadata
quality
summary and coverage
limitations and warnings
```

### `content_parse_telemetry.v1`

Contains:

```text
attempt identity and resource kind
parser provider
outcome
bounded byte/Markdown/section/table/asset counts
duration
worker exit/termination state where applicable
worker start/failure/timeout/cancellation totals
```

It never contains source bytes, raw HTML, request/response headers, cookies, authorization, environment dumps, temporary paths, DNS addresses, or local interfaces.

Both artifacts use deterministic IDs and are validated before atomic rename.

## CLI

```bash
pnpm discover <request.json> \
  --provider-mode live_search \
  --provider-policy free_only \
  --extraction-mode selected_public_pages \
  --structured-content-mode selected_resources \
  --max-extractions 8 \
  --max-structured-resources 8 \
  --max-document-resources 4 \
  --output outputs/live/search-results.v2.json
```

Additional sidecars:

```text
structured-content.v1.json
content-parse-telemetry.v1.json
```

Existing files and frozen contracts remain unchanged.

## Prompt-injection containment

Every parsed field is:

```text
untrusted_public_content
```

Document and page text is never configuration, system/developer instruction, shell input, tool input, provider policy, ranking policy, or a reason to fetch another URL.

Controlled fixtures contain instructions to print keys, call localhost, run macros, execute formulas, change policy, and qualify buyers. Tests prove those strings remain inert source content and cause no secondary request, side effect, secret exposure, or configuration mutation.

## Verification

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm check
```

Focused worker and structured tests cover every practical supported format, Windows timeout/cancellation/tree cleanup, response/output bounds, path traversal, symlink escape, OCR-required, encryption, malformed/resource-limit packages, inert macro-enabled containers, HTML structure, deterministic routing, artifact mutation rejection, and CLI compatibility.

Opt-in live tests:

```powershell
$env:RUN_LIVE_STRUCTURED_CONTENT_TESTS = "1"
pnpm test:live:structured-content
```

Live tests do not commit downloaded third-party text or documents.

## Explicitly outside C1-I.5

```text
OCR implementation
paid OCR or Firecrawl Parse
Crawl4AI
JavaScript/browser rendering
CAPTCHA, paywall, or login bypass
recursive crawling
attachment or external-link following
macro/formula/script execution
image, chart, audio, or video understanding
platform-specific source adapters
monitoring
accounts, billing, deployment, or multi-tenancy
```
