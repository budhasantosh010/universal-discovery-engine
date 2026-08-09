# Failures and limitations

## Current limitations

- Fixture mode is the safe default; live search is explicit and machine-local.
- Live source coverage is limited to HN Algolia/Firebase, Tavily basic search, and Brave web search. It is not universal web coverage.
- Live results contain search snippets and public result metadata only; no page-body crawl or deep extraction occurs.
- HN Firebase enriches selected Algolia items only and never traverses comment trees.
- Query planning is deterministic templates, not semantic reasoning.
- Entity resolution, claim-level lineage, contact verification, and outreach are future modules.
- Brave request usage and HN request usage remain in the separate live telemetry sidecar because the frozen V2 numeric cost field represents Tavily credits.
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

## C1-H live-provider implementation ledger

### 16. A local Harness checkpoint captured the untracked secret folder

**What:** The untracked `src/api keys/` folder appeared in local Harness checkpoint commits even though it was not on the working branch.<br>
**Where:** Local `refs/harness/checkpoints/*` refs in Project A.<br>
**When:** Before C1-H source edits.<br>
**Why:** Harness checkpoints snapshot the workspace independently of ordinary tracked-branch status.<br>
**How:** `git log --all -- "src/api keys"` and `git ls-tree` showed the secret filename in local checkpoint commits; no remote branch contained those commits.<br>
**Tried:** Stopped implementation, added `.env.local`, `.env.*.local`, `src/api keys/`, and `outputs/live/` ignores, removed every affected checkpoint ref, pruned unreachable objects, and re-audited all checkpoint refs.<br>
**Status:** Resolved locally; no remote branch contained the checkpoint commits. The operator supplied the current local `.env.local`; provider-dashboard rotation cannot be independently proven by repository tooling.<br>
**One-line solution:** Ignore secret paths before checkpointing, audit hidden refs as well as branches, and rotate provider keys whenever external exposure is possible.

### 17. Same-file batch edits dropped the Zod import

**What:** The new runtime schemas remained in `live-provider-config.ts`, but the `zod` import was absent.<br>
**Where:** C1-H configuration contract.<br>
**When:** First telemetry-schema typecheck.<br>
**Why:** Multiple replacements targeted the same file from one original snapshot, reproducing the repository's known batch-edit overwrite hazard.<br>
**How:** TypeScript reported `Cannot find name 'z'` while the schema declarations were present.<br>
**Tried:** Re-read the file and restored the import with a single SHA-guarded edit.<br>
**Status:** Resolved; strict TypeScript passes.<br>
**One-line solution:** Use one complete write or sequential fresh-state edits for multiple mutations in one file.

### 18. Missing Algolia `comment_text` was misclassified as a comment

**What:** Story hits without a `comment_text` property were normalized as comments.<br>
**Where:** HN Algolia normalizer.<br>
**When:** First provider-level mocked test run.<br>
**Why:** The check used `undefined !== null`, which is true for an absent optional field.<br>
**How:** A story expected to keep its title instead became `Comment on Hacker News discussion`.<br>
**Tried:** Required either an explicit `comment` tag or a non-null, non-undefined comment body.<br>
**Status:** Resolved; story and comment normalization tests pass.<br>
**One-line solution:** Distinguish absent optional fields from populated values explicitly.

### 19. Tavily rejected the initial ISO country value

**What:** The first live artifact produced HTTP 400 from Tavily while Brave succeeded.<br>
**Where:** Tavily request mapping for `geography.country = "US"`.<br>
**When:** First all-provider artifact attempt.<br>
**Why:** Tavily's country parameter accepts country names such as `united states`, not the two-letter code passed by the frozen request example.<br>
**How:** Redacted provider telemetry showed two Tavily HTTP 400 records with no secret exposure.<br>
**Tried:** Deterministically map explicit two-letter region codes through `Intl.DisplayNames` and added an ISO-country regression test.<br>
**Status:** Resolved; the repeated live artifact returned Tavily results and API-reported credits.<br>
**One-line solution:** Translate explicit ISO region codes into the provider's documented country-name vocabulary without inventing geography.

### 20. Generic HN story tags over-restricted real forum plans

**What:** The first live artifact's two HN plans succeeded structurally but returned zero hits, so no Firebase item was selected for enrichment.<br>
**Where:** HN Algolia request builder and the content-production proof request.<br>
**When:** First and second live artifact attempts.<br>
**Why:** Generic forum queries were forced to `tags=story`, and the rendered content-production queries were highly specific.<br>
**How:** Safe telemetry showed successful Algolia requests with zero results and zero Firebase operations.<br>
**Tried:** Removed the generic story tag while retaining deterministic `comment`, `ask_hn`, and `show_hn` tags; then used the existing `technology-function` pack's natural `video editing automation integration` developer query for the required proof rather than issuing an unrelated Firebase call.<br>
**Status:** Resolved; the two-plan live proof includes HN Algolia, selected Firebase enrichment, Tavily, and Brave.<br>
**One-line solution:** Apply provider tags only when semantically justified and prove enrichment from an actual selected search result.

### 21. `tsx -e` rejected top-level await during plan inspection

**What:** A read-only plan-inspection command failed before printing plans.<br>
**Where:** One-off `tsx -e` verification command.<br>
**When:** Diagnosing zero HN hits.<br>
**Why:** The eval path emitted CommonJS and does not support top-level await.<br>
**How:** esbuild reported `Top-level await is currently not supported with the cjs output format`.<br>
**Tried:** Wrapped the same read-only code in an async IIFE.<br>
**Status:** Resolved; plan source zones and rendered queries were inspected without changing files.<br>
**One-line solution:** Use an async IIFE for `tsx -e` commands that await filesystem or module work.

### 22. Accurate Tavily cost reporting requires `include_usage`

**What:** The original implementation brief's minimal body did not list `include_usage`, while the same brief required actual API-reported Tavily credits.<br>
**Where:** Tavily search request contract.<br>
**When:** Implementing mixed-provider cost accounting.<br>
**Why:** Current Tavily documentation makes usage reporting opt-in and may return zero for thresholded operations.<br>
**How:** Without the flag, provider-specific credit use may be absent and cannot be represented truthfully in V2.
**Tried:** Added only `include_usage: true`, retained basic search and every disabled answer/raw/crawl control, and tested request shape and returned usage handling.<br>
**Status:** Resolved; the real proof reported one Tavily request and one API-reported credit.<br>
**One-line solution:** Prefer current provider documentation when it is necessary to satisfy a stricter accounting requirement without expanding feature scope.

### 23. C1-H remains search-only

**Limitation:** Live providers return search snippets and public result metadata. No result page is fetched, crawled, rendered, or deeply extracted.<br>
**Consequence:** Coverage, evidence quality, publication time, identity, and contact hypotheses remain limited by provider snippets.<br>
**Safety boundary:** C1-H adds no Crawl4AI, Firecrawl, Scrapy, Playwright crawling, SearXNG, source-specific scraping, Tavily Extract/Crawl/Map/Research, Brave Local/News/Answers, contact enrichment, or outreach.<br>
**Next authorized milestone:** C1-I may add selective public-page fetching and extraction behind a separate contract, budget, robots/terms, and failure boundary.<br>
**One-line solution:** Treat live search as source discovery, not as proof that pages were deeply investigated.

### 24. One HN test changed after the repository formatter

**What:** The first aggregate C1-H `pnpm check` stopped at `format:check`.<br>
**Where:** `tests/providers/hacker-news-provider.test.ts`.<br>
**When:** Release validation after provider request fixes.<br>
**Why:** The generic-tag regression assertion was added after the repository-wide formatter run.<br>
**How:** Prettier named exactly one test file and no runtime source.<br>
**Tried:** Formatted the named file and reran the identical aggregate gate.<br>
**Status:** Resolved; formatting passes.<br>
**One-line solution:** Run the formatter after the final source and test mutation, not before it.

### 25. Strict lint exposed current-schema and test-helper cleanup

**What:** The second aggregate gate reached lint and reported deprecated Zod passthrough calls, type-only imports, one closure-state false positive, one control-character regex, one non-null assertion, and unsafe test stringification.<br>
**Where:** C1-H provider schemas, shared HTTP/sanitization, live runner, and mocked tests.<br>
**When:** First zero-warning lint run after the complete implementation.<br>
**Why:** Focused TypeScript and behavior tests do not cover every repository lint rule; several test helper imports were also lost by a same-file batch edit.<br>
**How:** ESLint reported 30 errors initially, then 22 after autofix, then 53 when unresolved helper calls survived without their imports.<br>
**Tried:** Replaced deprecated schemas with `z.looseObject`, used explicit timeout state, removed the control regex, guarded live configuration, added a typed fetch helper, restored imports sequentially from fresh state, and reran lint.<br>
**Status:** Resolved; zero-warning lint passes.<br>
**One-line solution:** Treat lint as a distinct release gate and repair shared types/helpers rather than suppressing strict rules.

### 26. Inline PowerShell command expressions broke the first security audit

**What:** The first final secret/scope audit command failed at PowerShell parsing before any audit step ran.<br>
**Where:** Release-verification orchestration only.<br>
**When:** After the final live artifact proof.<br>
**Why:** External commands and `$LASTEXITCODE` checks were embedded inside an inline `if` expression with mismatched parentheses.<br>
**How:** PowerShell reported missing closing parentheses and unexpected tokens.<br>
**Tried:** Split command results into simple intermediate boolean variables and reran the same audit.<br>
**Status:** Resolved; the corrected audit proved both secret paths ignored, originals preserved, no exact key value in tracked files/diff/non-secret tree, no frozen-contract or lockfile change, and no forbidden runtime imports.<br>
**One-line solution:** Store shell-command outcomes before formatting audit output instead of nesting commands inside expression syntax.

### 27. First C1-HF typecheck exposed exact-optional and doctor-contract drift

**What:** The first C1-HF compile reported optional-property construction errors, outdated SearXNG plan fields, and old Provider Doctor test assumptions.<br>
**Where:** Live-provider configuration, HTTP error metadata, SearXNG request mapping, and `tests/doctor/provider-doctor.test.ts`.<br>
**When:** Immediately after the policy, health-report, free-provider, and HTTP foundation was wired.<br>
**Why:** The repository enables `exactOptionalPropertyTypes`; the old doctor returned an array, while Doctor V2 returns `provider_health_report.v1`; the plan contract uses `languages`, not a singular language or temporal field.<br>
**How:** TypeScript reported ten precise compile errors without any runtime execution.<br>
**Tried:** Built optional objects through conditional spreads, cached the validated SearXNG URL, mapped the current plan fields, and rewrote doctor tests around the V2 report.<br>
**Status:** Resolved; strict TypeScript passes.<br>
**One-line solution:** Treat runtime schemas and exact optional types as the source of truth when evolving additive contracts.

### 28. Legacy C1-H tests assumed paid-first live execution without a policy

**What:** Ten existing tests failed after the live policy default changed to `free_only`.<br>
**Where:** Live CLI, runner, router, and configuration tests.<br>
**When:** First full regression suite after introducing C1-HF policy defaults.<br>
**Why:** C1-H previously treated live search as paid routing by default; C1-HF intentionally defaults live policy to free-only while preserving paid behavior under explicit `paid_deep`.<br>
**How:** Paid-provider tests entered the free ladder and correctly reported `FREE_SEARCH_ALL_PROVIDERS_FAILED`; router tests received policy routing instead of paid fallback/fanout.<br>
**Tried:** Marked legacy paid-routing scenarios explicitly `paid_deep`, retained their original assertions, and added separate free-only/balanced tests.<br>
**Status:** Resolved; all previous tests and new policy tests pass.<br>
**One-line solution:** Encode the intended provider policy explicitly in tests instead of relying on a superseded implicit default.

### 29. Startpage parser stopped at the result-title anchor

**What:** The parser extracted the Startpage title and URL but omitted the nearby description.<br>
**Where:** `resultContainer` in the Startpage HTML parser.<br>
**When:** First sanitized Startpage fixture test.<br>
**Why:** The anchor's own class contained the word `result`, so upward traversal returned the anchor instead of its surrounding result card.<br>
**How:** The focused test received an object without the expected snippet while every other field was correct.<br>
**Tried:** Began semantic container traversal at the anchor's parent and retained the bounded ancestor search.<br>
**Status:** Resolved; dynamic-class, description, script/style, challenge, zero-result, and drift tests pass.<br>
**One-line solution:** Search for the semantic result container above the title anchor, not on the anchor itself.

### 30. Initial C1-HF lint reported thirteen mechanical violations

**What:** Zero-warning lint found a control-character regex, unnecessary async callbacks and assertions, a string spread, one unused import, and unsafe test matchers.<br>
**Where:** Shared HTTP preview cleanup, free HTML text cleanup, Startpage traversal, policy executor, and focused provider tests.<br>
**When:** After all new C1-HF unit tests first passed.<br>
**Why:** Behavior and type tests do not enforce repository-specific static rules such as `no-control-regex`, Unicode-safe iteration, and strict matcher typing.<br>
**How:** ESLint reported thirteen errors and zero warnings.<br>
**Tried:** Replaced control regex/string spread with `for...of` code-point filtering, made parser callbacks synchronous, removed redundant casts/imports, and asserted provider codes through typed catch blocks.<br>
**Status:** Resolved; lint and TypeScript pass with zero warnings.<br>
**One-line solution:** Use explicit Unicode-safe cleanup and typed error assertions rather than lint suppressions.

### 31. Query-level provider failure initially aborted otherwise viable runs

**What:** The first policy executor threw immediately when every provider failed for one query.<br>
**Where:** `executePolicyRoute` free-only and balanced terminal branches.<br>
**When:** Preparing the real live-free artifact proof.<br>
**Why:** All-provider failure belongs at the whole-run boundary; another planned query may succeed through HN or a different source zone.<br>
**How:** Static flow review showed a blocked broad-web plan could discard earlier or later valid provider work.<br>
**Tried:** Returned an `all_providers_failed` query trace with warnings, then kept the existing runner-level check that fails only when no selected live provider succeeds anywhere in the run.<br>
**Status:** Resolved; query outcomes are preserved and run-level failure remains honest.<br>
**One-line solution:** Classify provider exhaustion per query, but decide fatal all-provider failure across the complete run.

### 32. Free HTML providers remain network-dependent

**Limitation:** DuckDuckGo and Startpage may rate-limit, challenge, block, or change HTML structure based on network and time.<br>
**Where:** Opt-in free live probes and real free-only discovery.<br>
**Why:** They expose public HTML search pages rather than a versioned structured API.<br>
**How:** The system may report `challenge_detected`, `schema_drift`, `rate_limited`, or `network_blocked` even when the implementation is correct.<br>
**Mitigation:** Use deterministic sanitized fixtures offline, diagnose live outcomes safely, continue the provider ladder, and never bypass challenges.<br>
**Status:** Permanent provider limitation.<br>
**One-line solution:** Treat HTML search as a replaceable best-effort provider and preserve honest fallback and coverage diagnostics.

### 33. First ignored `.env.local` settings update was parsed by PowerShell

**What:** The first command intended to add non-secret C1-HF provider settings stopped before execution.<br>
**Where:** Local release orchestration for Project A `.env.local`.<br>
**When:** Before Doctor V2 free-live probes.<br>
**Why:** PowerShell interpreted JavaScript regex text containing `${}` inside the inline `node -e` command.<br>
**How:** PowerShell reported an empty variable reference; the Node process never started and the file was not read or written.<br>
**Tried:** Replaced the inline JavaScript with native PowerShell regex replacement that updates only named non-secret settings and prints only a status marker.<br>
**Status:** Resolved; keys were never printed or modified, DuckDuckGo and Startpage became configured, and Doctor V2 probed them successfully.<br>
**One-line solution:** Use native shell-safe configuration edits for ignored env files and never embed another language's interpolation syntax in PowerShell strings.

### 34. Same-file CLI batch edits retained only their final fragments

**What:** The first C1-I CLI integration batch reported successful replacements, but `arguments.ts` and `print-summary.ts` retained references to variables and fields whose declarations had been overwritten.<br>
**Where:** `src/cli/arguments.ts` and `src/cli/print-summary.ts`.<br>
**When:** First strict TypeScript run after adding extraction CLI options and companion paths.<br>
**Why:** Multiple replacements targeted one original file snapshot; later writes overwrote earlier changes.<br>
**How:** TypeScript reported missing `configuredExtractionMode`/`configuredMaximumExtractions` variables and unknown summary properties.<br>
**Tried:** Re-read the actual files, rewrote each complete file once, and then rewrote `run-discovery.ts` as one coherent unit rather than stacking same-snapshot replacements.<br>
**Status:** Resolved; strict TypeScript and CLI tests pass.<br>
**One-line solution:** Use one complete write or sequential fresh-state edits when changing several regions of the same file.

### 35. Injected DNS resolvers initially bypassed defense-in-depth address validation

**What:** A focused SSRF test supplied one public and one private address through a test resolver, and the URL validator accepted both.<br>
**Where:** `PublicUrlSafetyValidator`.<br>
**When:** First mixed-DNS-answer test.<br>
**Why:** The production Node resolver already rejected blocked answers, but the validator trusted the resolver interface instead of enforcing the invariant itself.<br>
**How:** The promise resolved with the mixed address list instead of raising `URL_PRIVATE_NETWORK_BLOCKED`.<br>
**Tried:** Added address validation at both the resolver and validator boundary so production and injected implementations cannot silently weaken the rule.<br>
**Status:** Resolved; mixed public/private DNS answers are rejected.<br>
**One-line solution:** Enforce public-address invariants at every trust boundary, including dependency-injected test seams.

### 36. Node 24 requested all-address lookup results from the pinned connector

**What:** The first direct safe-connector tests failed before reaching the local injected test server.<br>
**Where:** The custom lookup callback in `NodeSafePublicConnector`.<br>
**When:** First DNS-pinning integration test on Node 24.<br>
**Why:** Node's HTTP stack requested `lookup` with `all: true`; the callback always returned the single-address overload and Node rejected the response shape.<br>
**How:** The connector produced a safe internal-invariant error even though the pinned test address and server were valid.<br>
**Tried:** Implemented both lookup callback shapes: a one-element address array for `all: true`, and the ordinary address/family result otherwise.<br>
**Status:** Resolved; direct tests prove pinned connection and original Host preservation without a normal hostname lookup.<br>
**One-line solution:** A custom DNS-pinning callback must honor Node's single-address and all-address lookup contracts.

### 37. Basic public extraction remains intentionally incomplete

**Limitation:** The extractor handles inert HTML/XHTML and bounded direct JSON-LD only. Dynamic sites, consent/login/challenge shells, PDFs, documents, media, comments, transcripts, and client-rendered content may yield partial, blocked, manual, or failed outcomes.<br>
**Where:** C1-I frontier and extraction artifacts.<br>
**Why:** This milestone proves the safe extractor interface and downstream handoff before adding broader content engines.<br>
**How:** Coverage limitations and per-page outcomes distinguish metadata/text/JSON-LD success from thin, blocked, challenge, JavaScript-required, unsupported, or failed pages.<br>
**Mitigation:** Preserve search snippets, continue other selected pages, expose limitations, and add future extractors only behind the same contracts and safety controls.<br>
**Status:** Deliberate product boundary.<br>
**One-line solution:** Treat basic HTML extraction as one bounded evidence source, not a claim of complete page or web coverage.

### 38. The public CLI parsed extraction options but did not forward them

**What:** `pnpm discover` accepted `--extraction-mode selected_public_pages` and `--max-extractions`, but the CLI composition root omitted both values when calling `runDiscoveryFromFile`.<br>
**Where:** `src/cli/index.ts`.<br>
**When:** Project B attempted the real cross-repository C1-I bridge proof after Project A had already passed direct runner and live extraction tests.<br>
**Why:** Existing tests covered argument parsing and direct `runDiscoveryFromFile` execution separately, but no test asserted the handoff between them.<br>
**How:** The actual command printed `extraction mode: none` and wrote no C1-I companion artifacts even though the arguments were valid.<br>
**Tried:** Forwarded both parsed fields through the CLI boundary, added a mocked composition-root regression test for extraction and search-only calls, reran the complete offline and live suites, and proved the actual command writes all three sidecars.<br>
**Status:** Resolved.<br>
**One-line solution:** Test executable composition boundaries, not only their parser and domain-runner halves in isolation.

### 39. Same-file batch edits repeatedly restored an earlier snapshot

**What:** Several multi-replacement edits against the same file retained only the final snapshot and silently restored earlier replacements.<br>
**Where:** The structured router, worker client, CLI composition root, and frontier integration during C1-I.5.<br>
**When:** While using batched exact-string edits for multiple locations in one file.<br>
**Why:** The editor evaluated same-file replacements against one original snapshot rather than chaining the results.<br>
**How:** Strict TypeScript and direct file inspection showed missing imports, reverted switch branches, and partially applied process types.<br>
**Tried:** Replaced affected files coherently or applied one guarded edit per file operation.<br>
**Status:** Resolved.<br>
**One-line solution:** Never batch multiple replacements for the same file; write the complete file or apply sequential guarded edits.

### 40. The first HTML code-block serializer preserved the code wrapper as text

**What:** A `<pre><code class="language-js">` block rendered the literal code element wrapper instead of a fenced JavaScript block.<br>
**Where:** `src/extraction/structured/html/html-markdown-renderer.ts`.<br>
**When:** The first structure-preservation test.<br>
**Why:** `node-html-parser` represents raw preformatted children differently from normal element children in this case.<br>
**How:** The test received a generic fence containing `<code ...>` markup.<br>
**Tried:** Added a bounded pre/code wrapper extraction path, decoded its inert inner content, and preserved the language class.<br>
**Status:** Resolved.<br>
**One-line solution:** Treat preformatted raw children as a bounded wrapper case instead of serializing their HTML markup as code text.

### 41. The first Windows process-tree proof exited before spawning long enough to test cleanup

**What:** The controlled worker intended to spawn a child process exited with code 1 before the timeout path.<br>
**Where:** `tests/fixtures/structured/workers/process-tree.mjs`.<br>
**When:** The first worker lifecycle matrix.<br>
**Why:** The fixture attempted to write its child PID into a marker subdirectory that did not exist.<br>
**How:** The client returned `DOCUMENT_WORKER_EXIT_FAILED` instead of `DOCUMENT_WORKER_TIMEOUT`.<br>
**Tried:** Created the project-owned marker directory inside the ignored test root before writing the PID.<br>
**Status:** Resolved; the rerun proved the child PID no longer existed after Windows tree termination.<br>
**One-line solution:** Initialize controlled test fixture state before entering the long-running worker path.

### 42. Structured mutation validation initially reported digest mismatch before private URL rejection

**What:** Mutating a valid artifact to a private final URL produced the generic deterministic-ID mismatch first.<br>
**Where:** `validateStructuredContentArtifactSet`.<br>
**When:** The first cross-format artifact mutation test.<br>
**Why:** Deterministic artifact-ID verification ran before per-item structural and security checks.<br>
**How:** The assertion received `STRUCTURED_CONTENT_DIGEST_MISMATCH` instead of the specific private-URL taxonomy.<br>
**Tried:** Moved deterministic ID verification after URL, reference, hash, section, table, link, asset, and telemetry validation.<br>
**Status:** Resolved.<br>
**One-line solution:** Validate specific security and contract invariants before aggregate deterministic identity.

## C1-J source-adapter and hiring ledger

### 43. Test fixtures used stale request and credibility vocabularies

**What:** The first aggregate C1-J typecheck rejected new tests even though focused runtime behavior had passed.<br>
**Where:** Source-target planning and artifact-validation fixtures.<br>
**When:** Final Project A aggregate gate.<br>
**Why:** The fixtures used `subject.kind` instead of the frozen `subject.type` field and invented a `secondary` credibility value outside `search_results.v2`.<br>
**How:** Strict TypeScript reported incompatible request and search-result shapes.<br>
**Tried:** Updated fixtures to the frozen request shape with an explicit description and used the existing `medium` credibility value.<br>
**Status:** Resolved; strict TypeScript and the complete offline suite pass.<br>
**One-line solution:** Build milestone tests from the frozen upstream contract vocabulary instead of introducing near-synonyms.

### 44. Hiring artifact URL validation initially missed literal private IP ranges

**What:** Persisted hiring artifacts rejected localhost names but initially allowed a literal private IP URL to reach later digest validation.<br>
**Where:** C1-J cross-artifact validator.<br>
**When:** Strict mutation tests.<br>
**Why:** The existing hostname blocklist did not classify all literal IPv4 and IPv6 private ranges at the artifact boundary.<br>
**How:** The private-URL mutation received a downstream identity error instead of the expected public-URL security code.<br>
**Tried:** Added explicit literal-IP classification before deterministic artifact identity checks.<br>
**Status:** Resolved; private IPv4/IPv6 artifact URLs are rejected specifically.<br>
**One-line solution:** Revalidate literal IP ranges in persisted artifacts even when the network connector already enforces SSRF policy.

### 45. Post-deduplication telemetry initially retained raw accepted counts

**What:** Per-attempt accepted counts reflected provider-returned jobs while aggregate totals reflected normalized and deduplicated jobs.<br>
**Where:** Hiring source-run telemetry reconciliation.<br>
**When:** Focused runner proof.<br>
**Why:** Attempt telemetry was emitted before final job ownership and duplicate removal were known.<br>
**How:** Strict totals validation detected impossible accepted-job reconciliation.<br>
**Tried:** Reconciled accepted counts to final primary board assignment and preserved duplicate and invalid removals as separate totals.<br>
**Status:** Resolved; attempt and aggregate telemetry reconcile deterministically.<br>
**One-line solution:** Finalize acceptance telemetry after normalization and deduplication, not at raw provider receipt.

### 46. Same-file multi-edit batches restored stale C1-J test content

**What:** Several batch replacements reported success but later same-file writes restored older fixture lines.<br>
**Where:** C1-J tests and the Ashby adapter repair.<br>
**When:** Strict gate and live-provider repair.<br>
**Why:** Multiple operations targeted one original file snapshot rather than chaining fresh file state.<br>
**How:** Re-read files still contained stale `subject.kind`, `secondary`, and null-unsafe expressions.<br>
**Tried:** Reapplied one exact guarded edit per file region and reran strict checks immediately.<br>
**Status:** Resolved.<br>
**One-line solution:** Never rely on multi-operation same-file batches for ordered mutations.

### 47. Current Greenhouse and Ashby public responses exposed bounded schema drift

**What:** The first real provider proof rejected current public Greenhouse and Ashby responses.<br>
**Where:** Provider response schemas only; normalized contracts were unchanged.<br>
**When:** Env-gated live verification after the offline suite passed.<br>
**Why:** Greenhouse may return `office.location = null`; Ashby now nests postal address fields and may return null public compensation summaries and optional strings.<br>
**How:** Both adapters returned explicit schema-drift errors without persisting partial raw responses.<br>
**Tried:** Added bounded nullable/nested public-field support, retained strict required IDs/titles/URLs, and reran mocked plus live tests.<br>
**Status:** Resolved; Greenhouse and Ashby live proofs pass.<br>
**One-line solution:** Tolerate documented public null/nesting variants while keeping required identity and URL fields strict.

### 48. The default live-test timeout was too short for a valid Lever response

**What:** Lever retrieval timed out at the test framework's five-second default despite the adapter's larger configured HTTP timeout.<br>
**Where:** Env-gated provider live suite.<br>
**When:** First all-provider live proof.<br>
**Why:** The test timeout was shorter than the bounded network timeout and retry budget.<br>
**How:** Lever was the only remaining failure after Workable succeeded and the other schema drift was identified.<br>
**Tried:** Added a dedicated `test:live:hiring` command with a 30-second test timeout and reran the same reviewed public targets.<br>
**Status:** Resolved; Greenhouse, Ashby, Lever, and Workable live proofs pass, while SmartRecruiters remains key-gated.<br>
**One-line solution:** Keep test-framework timeouts above the adapter's bounded live-network budget.

### 49. The executable discovery CLI parsed but did not forward C1-J source-adapter flags

**What:** A real cross-project probe reported `source adapter mode: none` even though the executable command received `--source-adapter-mode selected_sources --source-families hiring` and bounded hiring limits.<br>
**Where:** `src/cli/index.ts` composition root.<br>
**When:** Project B's required pinned real Project A → Project B integration proof.<br>
**Why:** `parseCliArguments` returned the C1-J values and `runDiscoveryFromFile` supported them, but the executable composition root forwarded only search, extraction, and structured-content options.<br>
**How:** Search succeeded but the four hiring sidecars were never produced, making the release CLI behavior diverge from the direct runner tests.<br>
**Tried:** Forwarded source-adapter mode, source families, and all three CLI hiring caps; added an executable-`main()` regression that proves the four sidecars are created from CLI flags.<br>
**Status:** Resolved; the executable CLI now reports `selected_sources` and emits all four validated C1-J sidecars.<br>
**One-line solution:** Test composition-root forwarding through the actual CLI entry point, not only the underlying runner API.

### 50. Real cross-project hiring proof could not rely on public web search availability

**What:** The first real Project A to Project B hiring proof exited before source-adapter execution because every configured keyless general-web search provider was unavailable for the query.<br>
**Where:** Live free-search target seeding for the C1-J bridge proof.<br>
**When:** Final cross-project verification after Project B browser work.<br>
**Why:** SearXNG was unconfigured and the public HTML search providers returned no executable result path, so a valid mission-supplied public ATS URL could not reach the hiring target planner.<br>
**How:** Project A exited with code 4 and `All selected live discovery providers failed or no configured provider could execute a planned query.` before the hiring sidecars were written.<br>
**Tried:** Preserved the free-search failure honestly, then allowed explicit public ATS URLs already present in the mission text to seed a cautious target hypothesis; the board still must pass normal public relationship validation before jobs are accepted.<br>
**Status:** Resolved without bypassing ATS validation or treating the mission hint as evidence.<br>
**One-line solution:** Treat mission-supplied public ATS URLs as unverified targeting hints while keeping public board validation mandatory.

### 51. Initial C1-J.2 focused tests exposed strict optional-shape and export collisions

**What:** The first Reddit typecheck failed on exact-optional properties, duplicate exported schema names, and two non-null assertions.<br>
**Where:** New C1-J.2 comment, merge, runner, signal, config, and barrel modules.<br>
**When:** First strict TypeScript/lint pass after the core Reddit runner was assembled.<br>
**Why:** Frozen universal types and strict compiler settings require omitted optional properties rather than explicit `undefined`, while the new community schemas initially reused names already exported by hiring/config modules.<br>
**How:** `tsc --noEmit` and zero-warning ESLint rejected the new shapes before any release test ran.<br>
**Tried:** Centralized community-specific schema names, omitted undefined fields structurally, removed unsafe assertions, and retained strict compiler/lint settings.<br>
**Status:** Resolved; strict TypeScript and lint pass.<br>
**One-line solution:** Keep community companions namespace-safe and construct exact-optional objects without explicit undefined values.

### 52. Unknown-date Reddit threads could retain an upstream confidence of one

**What:** A controlled temporal test found that a thread with no usable timestamp could still carry `dateConfidence=1` from an upstream candidate fixture.<br>
**Where:** Reddit merge and local temporal filtering.<br>
**When:** Expanded relevance/temporal proof.<br>
**Why:** The local temporal filter preserved the incoming date-confidence value when `createdAt` was missing or unparsable.<br>
**How:** The exact-boundary test correctly retained unknown-date evidence but showed unjustifiably high date certainty.<br>
**Tried:** Downgraded unknown/unparseable dates locally before ranking while preserving the evidence with an explicit limitation.<br>
**Status:** Resolved and covered by regression tests.<br>
**One-line solution:** Unknown dates may remain usable evidence, but their date confidence must be explicitly reduced before ranking.

### 53. Live Shreddit routes returned challenge pages while RSS and Arctic remained usable

**What:** Real public Shreddit listing/comment probes returned challenge/interstitial outcomes while Reddit RSS and Arctic Shift remained usable.<br>
**Where:** Env-gated C1-J.2 live Reddit proof.<br>
**When:** First live route verification.<br>
**Why:** Reddit may challenge unauthenticated server-rendered partial endpoints based on current network/rate conditions.<br>
**How:** The live proof classified `challenge_detected` without attempting cookies, login, browser automation, or bypass.<br>
**Tried:** Preserved challenge classification as a degraded optional lane and continued keyless RSS/archive evidence.<br>
**Status:** Expected live limitation; no bypass implemented.<br>
**One-line solution:** Treat Shreddit challenge as a truthful degraded lane and continue only with independent public keyless routes.

### 54. Running a route probe immediately before the full live mission poisoned the second proof

**What:** The first live-test ordering made a four-route diagnostic probe immediately precede the end-to-end mission, after which Reddit rate/challenge state caused all discovery routes in the second test to fail.<br>
**Where:** `tests/live/reddit-keyless.live.test.ts`.<br>
**When:** First combined live suite.<br>
**Why:** Two separate network-heavy proofs hit the same public Reddit origin back-to-back even though both were individually bounded.<br>
**How:** The diagnostic probe had already proven RSS success, but the following mission exited with `REDDIT_ALL_KEYLESS_ROUTES_FAILED`.<br>
**Tried:** Separately gated the route diagnostic so the end-to-end mission receives a fresh bounded run; the mission then passed with real threads and zero paid/authenticated use.<br>
**Status:** Resolved in the live-test harness.<br>
**One-line solution:** Do not stack independent live Reddit probes back-to-back; isolate diagnostics from the required end-to-end proof.

### 55. Independent route diagnostics can be rate-limited after a successful end-to-end mission

**What:** A diagnostic route probe run immediately after the successful mission saw RSS `rate_limited` and Shreddit `challenge_detected`.<br>
**Where:** Separate C1-J.2 live route diagnostic.<br>
**When:** Final live verification sequence.<br>
**Why:** Public Reddit anti-abuse/rate behavior is external and can change between consecutive requests.<br>
**How:** The mission had already succeeded with seven real threads; the later diagnostic correctly reported degradation rather than fabricated success.<br>
**Tried:** Changed the diagnostic assertion to require recognized bounded outcomes/no bypass, while the separate end-to-end mission remains the required successful-discovery proof.<br>
**Status:** Accepted live limitation with truthful telemetry.<br>
**One-line solution:** Use the fresh end-to-end run to prove successful discovery and use subsequent diagnostics only to verify safe classification/degradation.

### 56. Quick-depth Reddit runs were still too bursty for a public unauthenticated origin

**What:** Even with one-domain concurrency, quick depth could queue several dedicated RSS/listing requests back-to-back, increasing the chance of an otherwise healthy public RSS lane being challenged after a preceding probe.<br>
**Where:** Community Reddit HTTP client and quick-depth targeted RSS scheduling.<br>
**When:** Final real C1-J.2 reliability proof.<br>
**Why:** Concurrency one serialized requests but did not pace them, and quick depth still scheduled dedicated top/hot/new RSS feeds despite its small drill budget.<br>
**How:** The first combined live proof showed RSS success, then the next mission could lose every discovery lane to current anti-abuse state.<br>
**Tried:** Added a 750 ms per-run minimum interval between Reddit-origin requests and removed redundant dedicated listing-RSS fanout at quick depth while retaining global RSS, targeted subreddit RSS, Shreddit score enrichment, comments, and Arctic fallback.<br>
**Status:** Resolved; the required end-to-end live mission passed with 7 real threads, 3 signals, and zero paid/authenticated usage.<br>
**One-line solution:** Pace unauthenticated Reddit requests and keep quick depth genuinely minimal instead of bursting redundant listing feeds.

### 57. The final aggregate gate exposed one pre-existing formatter mismatch

**What:** `pnpm format:check` rejected the existing structured document-safety test even though that file still matched the published branch HEAD.<br>
**Where:** `tests/extraction/structured/document-safety.test.ts`.<br>
**When:** Final C1-J.2 aggregate release gate after adding the XML parser dependency.<br>
**Why:** The repository's current pinned Prettier 3.9.6 normalized one multiline timed Vitest case differently from the published file.<br>
**How:** The gate stopped before lint/type/tests while `git diff` confirmed the file was initially unchanged from HEAD.<br>
**Tried:** Applied only the repository formatter's mechanical rewrite to that single pre-existing test and reran the complete gate.<br>
**Status:** Resolved; the full aggregate gate then passed.<br>
**One-line solution:** Let the pinned repository formatter normalize the stale test layout rather than weakening the formatting gate.

### 57. Pre-C1-J.2 CLI regression still expected the community family to be rejected

**What:** The final aggregate suite had one stale CLI assertion expecting `--source-families community` to throw.<br>
**Where:** `tests/cli/cli-source-adapters.test.ts`.<br>
**When:** Final Project A release gate.<br>
**Why:** The assertion encoded the C1-J.1 hiring-only boundary and was not updated when C1-J.2 intentionally opened the community family.<br>
**How:** All new community tests passed, but the old regression failed because parsing correctly accepted `community`.<br>
**Tried:** Replaced the stale rejection assertion with a positive parse assertion while preserving invalid-mode and missing-family checks.<br>
**Status:** Resolved; the full aggregate suite passes.<br>
**One-line solution:** Update boundary regressions when a milestone intentionally authorizes a previously forbidden source family.

### 58. AnyDoc test residue made Prettier inspect already-deleted temporary files

**What:** A release format check failed on stale `outputs/.anydoc-test-*` and document-safety temporary directories whose files had already been removed.<br>
**Where:** Repository-local test-output directories created by structured-document tests.<br>
**When:** Final Project A release gate after the full test suite.<br>
**Why:** Test cleanup left transient directory entries long enough for repository-wide Prettier discovery to encounter missing files.<br>
**How:** Prettier reported `ENOENT` for temporary parser inputs even though production files were formatted.<br>
**Tried:** Removed repository-owned test residue before the release gate and reran the complete check.<br>
**Status:** Resolved; the complete gate passes.<br>
**One-line solution:** Purge repository-owned parser test residue before repository-wide formatting/release checks.

### 59. Full-suite load pushed one legacy AnyDoc safety test past its five-second default

**What:** The first final C1-J.2 aggregate gate timed out one pre-existing structured-document safety test while 546 other tests passed.<br>
**Where:** `tests/extraction/structured/document-safety.test.ts`, malformed/resource-limit package classification.<br>
**When:** Final Project A release gate under the complete 90-file Vitest suite.<br>
**Why:** The case launches two real document-worker parses and exceeded Vitest's generic five-second per-test timeout only under full-suite process load.<br>
**How:** The timeout left a worker-owned temp directory briefly locked; the exact case then passed alone in about 3.6 seconds.<br>
**Tried:** Re-ran the exact case alone, confirmed production behavior, raised only that integration-style test timeout to 15 seconds, purged repo-owned parser residue, and reran the complete gate.<br>
**Status:** Resolved; the complete gate passes with 547 tests and unchanged production document logic.<br>
**One-line solution:** Give real worker integration tests a timeout that covers bounded full-suite process contention instead of changing production behavior.

### 60. The C1-J.2 thread/comment manifests were generic in name but Reddit-specific in frozen shape

**What:** The C1-J.3 pre-edit inspection found that `thread_manifest.v1` and `comment_collection_manifest.v1` from C1-J.2 hard-code the community/Reddit source family and Reddit-sized bounds despite their generic names.<br>
**Where:** Frozen C1-J.2 community contracts.<br>
**When:** C1-J.3 contract design.<br>
**Why:** C1-J.2 was the first universal-thread consumer and froze source-family details into its manifest companion.<br>
**How:** Reusing those manifests for GitHub would require mutating a published contract or lying about `sourceFamily`/adapter identity.<br>
**Tried:** Kept frozen universal `thread.v1` and `comment_collection.v1` unchanged, and added developer-specific manifest/metadata companions around those universal files.<br>
**Status:** Resolved without contract mutation.<br>
**One-line solution:** Reuse truly universal conversation artifacts but add a new source-family companion when an earlier frozen manifest is not actually source-independent.

### 61. Reserved GitHub qualifiers inside quotes initially survived sanitation

**What:** The first C1-J.3 qualifier test removed normal `created:`/`repo:`/`is:` forms but left a single-quoted complete qualifier such as `'created:>2025-01-01'`.<br>
**Where:** Developer GitHub query sanitizer.<br>
**When:** First focused C1-J.3 test run.<br>
**Why:** The initial regex handled quoted qualifier values, not a quote wrapping the entire qualifier expression.<br>
**How:** The semantic query retained source syntax that could conflict with engine-owned temporal/repository constraints.<br>
**Tried:** Added a dedicated whole-quoted-qualifier pass before the normal qualifier pass and kept qualifier-only rejection.<br>
**Status:** Resolved; normal, quoted, mixed, and qualifier-only cases pass.<br>
**One-line solution:** Strip both quoted values and wholly quoted reserved GitHub qualifiers before constructing controlled search syntax.

### 62. Private GitHub results are a rejection outcome, not automatically an all-route transport failure

**What:** An early test expected `GITHUB_ALL_PUBLIC_ROUTES_FAILED` whenever mocked GitHub search returned only a private repository.<br>
**Where:** C1-J.3 controlled public-only test.<br>
**When:** First source-runner proof.<br>
**Why:** Search transport had actually succeeded; the product correctly rejected the private repository before persistence, leaving a valid zero-public-evidence/degraded outcome rather than a transport failure.<br>
**How:** Repository/thread/comment/signal artifacts remained empty and private-resource rejection telemetry incremented.<br>
**Tried:** Corrected the test to assert the real security invariant: private data never persists or drills, and the rejection count remains explicit.<br>
**Status:** Resolved.<br>
**One-line solution:** Distinguish successful retrieval followed by policy rejection from provider transport failure while preserving the public-only boundary.

### 63. GitHub release metadata contains asset URLs even when the engine never downloads assets

**What:** The first anonymous live C1-J.3 release proof incorrectly asserted that the GitHub release API response itself would not contain `browser_download_url` fields.<br>
**Where:** `tests/live/github-developer.live.test.ts`.<br>
**When:** Final anonymous GitHub live verification.<br>
**Why:** GitHub legitimately includes asset metadata and download URLs inside the release-metadata response even when the client never follows those URLs.<br>
**How:** Repository, issue/PR, and complete mission proofs passed, while only the over-strict release assertion failed.<br>
**Tried:** Replaced the response-shape assertion with a network-observation assertion proving the client makes exactly one bounded release-metadata request and never requests `/releases/assets/` or `/download/` URLs.<br>
**Status:** Resolved; the anonymous live GitHub suite passes 4/4 with zero paid requests/credits and no write operations.<br>
**One-line solution:** Verify forbidden network behavior directly instead of rejecting harmless metadata fields returned by the upstream API.

### 64. Initial C1-J.5 arXiv query was over-constrained

**What:** The first real Tech/AI specialized live proof reached the public arXiv Atom API but returned no accepted finding.<br>
**Where:** `src/source-adapters/specialized/adapters/arxiv-public-api.ts` and `tests/live/specialized-sources.live.test.ts`.<br>
**When:** First C1-J.5 real arXiv release proof.<br>
**Why:** The adapter constructed one large quoted exact phrase from many mission terms, which was much narrower than intended.<br>
**How:** Pack selection and transport succeeded, but the expected arXiv finding was absent.<br>
**Tried:** Replaced the single giant phrase with a bounded deterministic OR of normalized mission phrases; kept local relevance/temporal checks authoritative.<br>
**Status:** Resolved; the final real arXiv live proof passes with zero paid usage.<br>
**One-line solution:** Use a bounded OR of mission phrases instead of one over-constrained exact arXiv phrase.

### 65. Non-tech specialized live proof initially used inconsistent extraction limits

**What:** The first GOV.UK HR live proof failed before network extraction with `EXTRACTION_BUDGET_INVALID`.<br>
**Where:** `tests/live/specialized-sources.live.test.ts`.<br>
**When:** First non-tech C1-J.5 live verification.<br>
**Why:** The test set a total extraction limit of two while leaving a default per-query limit of three.<br>
**How:** The shared extraction configuration correctly rejected an impossible budget before making the request.<br>
**Tried:** Set both per-query and per-domain ceilings to two, matching the intended total cap.<br>
**Status:** Resolved; the real GOV.UK proof passes and specialized page telemetry remains within the global cap.<br>
**One-line solution:** Keep per-query/per-domain extraction ceilings at or below the total specialized proof budget.

### 66. Dynamic page-discovered feeds were removed as executable follow-up routes

**What:** Early C1-J.5 candidate classification exposed page-discovered alternate-feed URLs as possible `generic_feed` routes.<br>
**Where:** Specialized candidate evaluator and generic executor.<br>
**When:** Security review before final release.<br>
**Why:** Feed discovery metadata was initially treated as routing convenience rather than untrusted downloaded content.<br>
**How:** A hostile page could potentially advertise an attacker-selected feed URL, violating the rule that downloaded content must not become tool/fetch arguments.<br>
**Tried:** Removed dynamic feed-route creation, made trusted registry feed routes carry a concrete URL, validated same registrable domain, and changed the executor to ignore page-discovered feed URLs for follow-up fetching.<br>
**Status:** Resolved and covered by regression tests.<br>
**One-line solution:** Only validated operator/registry feed URLs may drive feed retrieval; page-discovered URLs remain inert evidence.
