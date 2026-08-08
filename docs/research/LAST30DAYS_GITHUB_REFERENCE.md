# Last30Days GitHub reference — C1-J.3 decision record

## Scope

C1-J.3 inspected the GitHub implementation and tests in `mvanhorn/last30days-skill` before implementing Project A. The reference is used as a research input, not as a runtime dependency and not as a contract source of truth.

## Decision table

| Upstream pattern                                                    | Decision                 | C1-J.3 treatment                                                                                                                                                              | Reason                                                                                                                     |
| ------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Public `/search/issues` discovery                                   | adopted                  | `github_issue_pr_search` uses the official REST search endpoint for controlled issue and PR lanes                                                                             | Useful public discovery primitive and already proven by upstream tests                                                     |
| Anonymous low-budget fallback                                       | adopted                  | Public REST remains available with no GitHub token                                                                                                                            | Missing auth must not disable public GitHub intelligence                                                                   |
| Authenticated-free mode                                             | adopted                  | Optional `DISCOVERY_GITHUB_TOKEN` increases the available operator request budget while public-only checks remain mandatory                                                   | Useful operational budget without a paid provider                                                                          |
| Exact local date filtering                                          | adopted                  | Created/updated windows are checked after normalization even when upstream qualifiers are present                                                                             | Search filtering is not trusted as the only temporal boundary                                                              |
| Strip user GitHub qualifiers before constructing controlled queries | adopted and strengthened | Versioned sanitizer removes created/updated/repo/user/org/is/type/state/label/sort/stars/forks/language qualifiers, including quoted forms; qualifier-only input fails closed | Upstream had a real qualifier collision failure mode; controlled internal syntax avoids filter corruption                  |
| Issue vs PR detection                                               | adopted                  | `is:issue` / `is:pr` are requested independently and source-native PR markers are still inspected                                                                             | Search results can represent both kinds                                                                                    |
| Relevance plus bounded engagement                                   | adopted and strengthened | Mission relevance is the dominant score; reactions/comments/freshness are bounded bonuses and forks receive a penalty                                                         | Popular unrelated items must not outrank directly relevant evidence                                                        |
| Top-N comment enrichment                                            | adopted and generalized  | 3/5/8 drill selection with bounded issue comments, PR review comments, optional review bodies, and optional Discussions comments                                              | Prevents unbounded fan-out                                                                                                 |
| Transport failure is different from zero results                    | adopted                  | `zero_results` is reserved for valid empty responses; auth/rate/timeout/schema failures are explicit attempts/degradation                                                     | Avoids laundering operational failure into “nothing found”                                                                 |
| Token resolution from environment                                   | adopted                  | Project A secret configuration / environment loader owns `DISCOVERY_GITHUB_TOKEN`                                                                                             | Keeps credential ownership in the source engine                                                                            |
| Automatic `gh auth token` fallback                                  | **not adopted**          | `DISCOVERY_GITHUB_ALLOW_GH_CLI_TOKEN` defaults false and is rejected in C1-J.3                                                                                                | Implicit CLI credential harvesting widens the trust boundary and could leak credentials through process output/diagnostics |
| Person push-event/user profiling lane                               | **not adopted**          | No user-event or developer-profile collection                                                                                                                                 | Developer/person profiling is outside C1-J.3 product need and privacy boundary                                             |
| README/source-file/code inspection                                  | **not adopted**          | No code search, raw file fetch, clone, diff/patch, or repository archive                                                                                                      | C1-J.3 is technical-market conversation/repository metadata intelligence, not codebase ingestion                           |
| GitHub-to-real-person enrichment                                    | **not adopted**          | Public handles remain source attribution only                                                                                                                                 | Buyer/contact identity enrichment is explicitly excluded                                                                   |

## Improvements over the reference boundary

C1-J.3 adds several product/security controls that are not inherited blindly from the reference:

- hard public-only repository enforcement before persistence and drill;
- a single allowlisted GitHub API host;
- explicit search/core/graphql rate-limit accounting;
- bounded `Retry-After` / reset handling and stop-on-limit behavior;
- deterministic repository/thread/comment/signal identities;
- repository metadata, PR detail, review comments/reviews, published releases, and optional public Discussions;
- source-native PR review path/line metadata without storing `diff_hunk`;
- deterministic developer-demand/technical-pain signals with false-positive suppression;
- private-resource rejection telemetry;
- zero-paid-use telemetry;
- Provider Doctor support;
- recursive secret/private imported-field rejection;
- no GitHub write operations.

## Test patterns preserved

The C1-J.3 test suite specifically preserves the upstream lessons around:

```text
anonymous fallback
bad-auth fallback
rate-limit handling
issue vs PR identification
local created/updated filtering
reserved qualifier sanitation
qualifier-only rejection
relevance ahead of engagement
bounded drill
zero results vs failure
```

## Runtime dependency decision

There is no package, source import, CLI dependency, or process call from Project A to `last30days-skill`. The reference remains research evidence only.
