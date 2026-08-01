# Failures and limitations

## Current limitations

- Fixture-only and network-independent.
- Source coverage represents fixture catalog coverage, not internet coverage.
- Query planning is deterministic templates, not semantic reasoning.
- Entity resolution and claim-level lineage are future modules.
- Only fixture provider capability exists.
- `search_results.v2` is intentionally not backward-compatible with frozen V1.
- No V1-to-V2 adapter exists.

## Failure ledger

### 3. Initial dependency pin was unavailable

**What:** `pnpm install` could not resolve the pinned Zod version.<br>
**Where:** Standalone Project A `package.json`.<br>
**When:** First installation after the core scaffold.<br>
**Why:** `zod@4.0.18` was not published in the configured registry; the registry reported `4.4.3` as the current stable release.<br>
**How:** pnpm returned `ERR_PNPM_NO_MATCHING_VERSION`.<br>
**Tried:** Replaced only the unavailable direct dependency pin with `4.4.3` and reran the same install.<br>
**Status:** Resolved.<br>
**One-line solution:** Pin a published stable dependency version and preserve the lockfile.

### 4. Extensible Zod schemas widened internal types during the first strict gate

**What:** TypeScript treated source zones, search methods, and signal intents as plain strings in inferred artifact and plan types.<br>
**Where:** Contract schemas feeding planning, execution, provider selection, and coverage.<br>
**When:** First `pnpm typecheck` after the core architecture was written.<br>
**Why:** The generic extensible-string helper preserved runtime validation but Zod inference widened the union to `string`.<br>
**How:** Strict TypeScript rejected string values where the known-or-`custom:` unions were expected.<br>
**Tried:** Bound the three runtime schemas to explicit `ZodType<SourceZone | SearchMethod | SignalIntent>` contracts and fixed related readonly/lint details at their source.<br>
**Status:** Repaired; awaiting rerun.<br>
**One-line solution:** Anchor extensible runtime schemas to explicit internal union types instead of scattering casts across consumers.

### 5. Multiple same-file replacements preserved only the final change

**What:** Two files retained only the last replacement from a multi-edit batch.<br>
**Where:** Query variable types and fixture provider capability typing.<br>
**When:** First repair pass after strict typecheck.<br>
**Why:** The batch editor applies same-file replacements from one original snapshot, so earlier replacements can be overwritten by later writes.<br>
**How:** Inspection showed the final edit present while earlier changes were absent.<br>
**Tried:** Rewrote each affected file once with its complete intended content.<br>
**Status:** Resolved; awaiting strict-gate rerun.<br>
**One-line solution:** Use a single full-file rewrite when several changes target one file.

### 6. First portability benchmark exposed cross-domain fixture leakage and unstable clocks

**What:** All seven architecture portability cases failed after the first successful CLI run.<br>
**Where:** Fixture matching and benchmark execution context.<br>
**When:** First behavioral proof after CLI and examples were added.<br>
**Why:** A source-zone match could score a fixture from an unrelated domain pack, and benchmark runs used separate real-time timestamps.<br>
**How:** The video example returned 500 raw records and 32 deduped records instead of a targeted domain set; deterministic comparison also included changing `discoveredAt` values.<br>
**Tried:** Required domain-pack eligibility before scoring and injected one fixed benchmark clock into both runs.<br>
**Status:** Repaired; awaiting benchmark rerun.<br>
**One-line solution:** Filter fixtures by compiled domain context before scoring and inject clocks into deterministic verification.

### 7. First complete test gate exposed pre-validation loss of the original description

**What:** The compiler's `originalDescription` omitted leading and trailing whitespace from the external input.<br>
**Where:** `request-compiler.ts` and its preservation test.<br>
**When:** First run of the complete 73-test matrix.<br>
**Why:** Zod's validated request schema trims `description` before the compiler copied it.<br>
**How:** The test expected the exact external string but received the schema-trimmed string.<br>
**Tried:** Captured the raw string from the unknown external object before runtime validation, while still validating and normalizing the executable request separately.<br>
**Status:** Repaired; awaiting full-gate rerun.<br>
**One-line solution:** Preserve raw user input before destructive normalization and keep the validated IR as a separate value.

### 8. Two verification assertions used overly weak TypeScript construction or identity equality

**What:** One test constructed a query template from a possibly missing array entry, and another expected schema parsing to preserve object identity.<br>
**Where:** Domain-pack conflict test and runner artifact validation test.<br>
**When:** First complete test gate.<br>
**Why:** Strict indexed access correctly treated the template as optional; Zod parsing returns an equivalent validated object, not necessarily the same reference.<br>
**How:** TypeScript failed the conflict fixture, while Vitest reported equal serialization with failed `toBe` identity.<br>
**Tried:** Guarded the indexed template, typed the fixture as `DomainPackV1`, and asserted strict deep equality.<br>
**Status:** Repaired; awaiting rerun.<br>
**One-line solution:** Make test fixtures satisfy strict contracts and compare validated values structurally rather than by reference.

## Architecture refinement before release

The pre-release CTO review tightened fixture matching so a domain-pack match is eligibility, not sufficient relevance by itself. It also wired the injected ID generator into execution telemetry and separated production compilation from test compilation through `tsconfig.build.json`. These were preventative architecture improvements, not feature expansion. A second review made the Source Atlas operational rather than decorative: unsupported source zones are now excluded from execution plans and preserved as explicit coverage gaps.

### 9. Domain eligibility was still double-counted as query relevance

**What:** A targeted fixture-provider test still received all seven records from one domain for one query.<br>
**Where:** Fixture match scoring after the first CTO refinement.<br>
**When:** Post-refinement full gate.<br>
**Why:** The matcher first rejected unrelated domain packs, then also awarded four score points for the same domain-pack match; ordinary subject-token overlap pushed every same-domain record above the threshold.<br>
**How:** The provider returned seven records where the test required a targeted subset.<br>
**Tried:** Removed domain-pack points from relevance scoring while retaining domain pack as a mandatory eligibility gate.<br>
**Status:** Repaired; awaiting rerun.<br>
**One-line solution:** Use broad context for eligibility once, then rank relevance only with query-specific evidence.

### 10. Final CLI execution revealed redundant plans and geography-created relevance

**What:** Every plan still returned all seven records in its eligible domain, producing 175 raw records for a six-result artifact.<br>
**Where:** Query generation, plan construction, and fixture match scoring.<br>
**When:** Required final execution of all seven CLI examples.<br>
**Why:** Every subproblem generated every preferred template, falsification queries repeated across all customer subproblems, plans were not globally deduplicated, and country/region points could push an otherwise irrelevant record over the threshold.<br>
**How:** Video and SaaS examples executed 25 plans × seven results; dedupe hid the excess by returning six records.<br>
**Tried:** Restricted templates to subproblem-specific signal families, generated falsification only in the negative subproblem, globally deduplicated plans, added explicit directory/publication queries, and made geography a boost only after query-specific relevance is established.<br>
**Status:** Repaired; awaiting final CLI and benchmark rerun.<br>
**One-line solution:** Eliminate redundant work in planning and never allow contextual boosts to substitute for actual query relevance.

### 11. Final release format check found unformatted completion documents

**What:** The first final `pnpm format:check` named six newly written documentation and fixture files.<br>
**Where:** Contract compatibility, completion summary, fixture README/artifact, failure ledger, and root README.<br>
**When:** After generating the canonical fixture and writing Phase A completion documentation.<br>
**Why:** Those files were created after the last repository-wide formatter run.<br>
**How:** Prettier exited with code 1 and listed exactly the six files; no runtime or test source was named.<br>
**Tried:** Recorded the failure, ran the repository formatter, and reran the identical format gate.<br>
**Status:** Resolved; the identical format gate passed.<br>
**One-line solution:** Run the formatter after the final generated artifact and documentation writes, not before them.

### 12. Local connector interruption delayed the aggregate release gate

**What:** The first attempts to run the aggregate `pnpm check` did not reach the repository.<br>
**Where:** ChatGPT Harness transport, with DevSpace attempted only as a read-only verification fallback.<br>
**When:** After the individual format, lint, typecheck, test, and build gates had already passed.<br>
**Why:** Harness temporarily returned a transport connection failure; DevSpace separately returned an account connection error.<br>
**How:** Neither connector started a project command, and the working tree remained unchanged.<br>
**Tried:** Retried the primary Harness without changing source; the exact idempotent `pnpm check` later completed successfully.<br>
**Status:** Resolved; aggregate verification passed.<br>
**One-line solution:** Treat connector transport failures as non-executions, preserve the working tree, and rerun the same idempotent command when connectivity returns.

### 13. Final combined rerun used an unsupported PowerShell separator

**What:** The first resumed combined release command failed before running any package script.<br>
**Where:** Windows PowerShell command parsing in the Harness execution shell.<br>
**When:** Final post-ledger verification rerun.<br>
**Why:** This PowerShell version does not support `&&` as a statement separator.<br>
**How:** The parser rejected both `&&` tokens and returned `InvalidEndOfLine`; no repository command executed.<br>
**Tried:** Replaced `&&` with semicolon-separated commands and explicit `$LASTEXITCODE` guards.<br>
**Status:** Resolved; the corrected command passed formatting, checks, build, and benchmark.<br>
**One-line solution:** Use explicit PowerShell exit-code guards instead of Bash-style `&&` on this machine.

### 14. Reused idempotency key blocked the first Git scope audit

**What:** The first final Git scope-audit request was rejected before execution.<br>
**Where:** Harness `run_command` idempotency validation.<br>
**When:** After artifact and dependency-boundary validation.<br>
**Why:** The supplied operation ID had already been associated with a different or unverifiable request.<br>
**How:** Harness returned `IDEMPOTENCY_CONFLICT`; no Git command ran and the repository remained unchanged.<br>
**Tried:** Reissued the identical read-only audit with a fresh operation ID.<br>
**Status:** Resolved; branch, remote, status, ignore, and whitespace checks passed.<br>
**One-line solution:** Use a fresh stable operation ID whenever the command payload changes or prior ownership is uncertain.

### 15. Intent-to-add review exposed Markdown hard-break whitespace

**What:** `git diff --check` flagged the failure ledger after untracked files were made visible with intent-to-add.<br>
**Where:** `docs/FAILURES_AND_LIMITATIONS.md`.<br>
**When:** Final complete-diff review before commit.<br>
**Why:** Markdown two-space hard breaks are semantically intentional but are still trailing whitespace to Git.<br>
**How:** Git listed each ledger field line ending in two spaces and exited with code 2.<br>
**Tried:** Replaced two-space hard breaks with explicit `<br>` tags and reran formatting and the complete diff audit.<br>
**Status:** Resolved; formatting, all checks, benchmark, and `git diff --check` passed.<br>
**One-line solution:** Use explicit HTML line breaks in audit-sensitive Markdown instead of trailing-space hard breaks.

## Final Phase A verification status

- `search_results.v1` remains frozen and unchanged.
- Project A implements and validates `search_results.v2`, schema `2.0`.
- The standalone project has no Cluvvi import or filesystem dependency.
- Request compilation, composable domain packs, operational Source Atlas, planning, provider selection, fixture matching, execution telemetry, normalization, dedupe, coverage, runner, CLI, and benchmark are implemented.
- The same runner executes seven industry examples without industry-specific runner branches.
- All seven finalized CLI artifacts validate and contain positive, weak, stale, and negative fixture evidence.
- All fixture URLs use `.invalid` domains and every provider category is `fixture`.
- Provider failures are isolated; no compatible-provider cases are reported without silent fixture substitution.
- The canonical deterministic fixture is `fixtures/video-editing.search-results.v2.json`.
- Project B V2 validation and Evidence Engine consumption remain pending.
- No live provider, network request, crawler, scraper, browser automation, LLM, embeddings, database, enrichment, buyer scoring, outreach, CRM, auth, billing, or V1-to-V2 adapter was added.

### 1. Initial Phase A attempt was blocked by an approved-root boundary

**What:** The Harness refused to open the standalone directory.<br>
**Where:** `C:\Users\Lenovo\Music\Startups\Cluvvi\Separate Discovery engine`.<br>
**When:** Before inspection or code changes.<br>
**Why:** The folder had not yet been added to approved roots.<br>
**How:** `start_task` and `register_project` returned an outside-approved-roots error.<br>
**Tried:** DevSpace fallback, which returned an account connection error.<br>
**Status:** Resolved after the operator added the folder to Harness.<br>
**One-line solution:** Approve the exact project root before starting repository work.

### 2. Frozen V1 conflicted with the expanded implementation brief

**What:** The new brief required additional required fields while naming the artifact V1.<br>
**Where:** Cluvvi frozen `SEARCH_RESULTS_V1_CONTRACT.md` versus the Phase A brief.<br>
**When:** Before implementation code.<br>
**Why:** Required structural changes are not additive-compatible under the frozen V1 policy.<br>
**How:** V1 required `sourceType`; the new shape required request, semantic-plan, and coverage structure and changed provider breakdown.<br>
**Tried:** Stopped and reported the exact conflict rather than creating schema drift.<br>
**Status:** Resolved by explicit Option A: preserve V1 and create V2.<br>
**One-line solution:** Version required structural contract changes instead of reinterpreting a frozen schema.
