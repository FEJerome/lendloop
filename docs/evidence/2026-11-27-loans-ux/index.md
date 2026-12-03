# Loans UX remediation evidence — 2026-11-27

> Status: the 11-27 UX remediation and the global-pending / duplicate-prevention follow-ups each passed independent review. The conflict auto-rejection follow-up has implementation self-check **PASS** (61/61 contracts, 20/20 mutation-red, 20/20 real A/B) with its independent review pending. Final user role/visual approval remains pending.
> Scope: loan-return two-step confirmation (`returnRequested`), application-shell navigation, Active/History grouping with per-page pagination, real-time pending-request badge/summary, state-appropriate actions, tests, and documentation.
> Outside scope: n8n, notifications, admin UI, listing editing/deletion UI, production deployment, commit, and publication.

## Commands and results (initial remediation run; superseded by the follow-ups below)

| Command | Result | Detail |
|---|---|---|
| `npm test` | **PASS** | 4 files, **57/57** tests |
| `npm run test:mutations` | **PASS** | **17/17 RED CONFIRMED** with defect-specific failure signatures |
| `npm run lint` | **PASS** | No warnings or errors |
| `npm run typecheck` | **PASS** | No diagnostics |
| `npm run build` | **PASS** | Development server stopped first; Next.js production build succeeded |
| `npm audit` | **PASS** | **0 vulnerabilities** |
| `npm run verify:loans` | **PASS** | **18/18** real A/B assertions, 0 console/page/cleanup errors |
| `npm run verify:live:anonymous` | **PASS** | 4 public rows, exact six-field whitelist, `currentUser: null`, protected `error.data = Not authenticated` |
| `npm run verify:browser` | **PASS** | **7/7** signed-in A baseline assertions, 0 console/page/cleanup errors |

Final machine-readable results:

- [Loans A/B result](loans-result.json)
- [Mutation-red result](mutation-result.json)
- [Anonymous live result](anonymous-result.json)
- [Signed-in A baseline result](browser-result.json)
- [Static checks](static-checks.json)

## New real A/B assertions

The final `verify:loans` run started with **0** pending incoming requests for A, so badge appearance from zero is real evidence rather than only a count increment.

| Assertion | Result |
|---|---|
| Anonymous sees the public listing and neither workshop navigation nor request area | PASS |
| Pending summary/badge is hidden while A has no pending requests | PASS |
| Past start shows product-owned inline error without success | PASS |
| Advancing start immediately preserves end, updates `min`, and shows inline range error | PASS |
| End minimum follows start and reversed range is rejected inline | PASS |
| Same-day valid request appears once in My requests Active | PASS |
| **Badge and summary appear for A without a page reload after B submits** | PASS |
| A approves B and public availability is removed | PASS |
| **B requests return → Return pending, listing stays unavailable** | PASS |
| **A confirms receipt → Returned, public availability restored, exact message** | PASS |
| **A marks returned directly from Approved (one-step path)** | PASS |
| A rejects a pending request without changing availability | PASS |
| B cancels a pending request with unchanged-availability feedback | PASS |
| Approved cancellation restores availability with matching feedback | PASS |
| Additional terminal record created for pagination coverage | PASS |
| **Active excludes terminal states; History collapsed by default and pages 5 at a time** | PASS |
| **1440px sidebar sits left of the workshop and marks My workshop as current** | PASS |
| **390px uses top tabs above content; neither view overflows horizontally** | PASS |

## Screenshots

| File | Content |
|---|---|
| [01-invalid-past-date.png](01-invalid-past-date.png) | Product-owned past-start error in the request dialog |
| [02-b-requested.png](02-b-requested.png) | B's new request in Active |
| [03-a-pending-signal.png](03-a-pending-signal.png) | A's real-time summary and Incoming badge |
| [04-a-approved.png](04-a-approved.png) | A after approval, listing unavailable |
| [05-b-return-pending.png](05-b-return-pending.png) | B's `Return pending` plus awaiting-confirmation hint |
| [06-a-confirm-return.png](06-a-confirm-return.png) | A's Confirm return action |
| [07-b-return-history.png](07-b-return-history.png) | B's returned record inside expanded History |
| [08-b-history-pagination.png](08-b-history-pagination.png) | History page size and Load more |
| [09-b-workshop-desktop.png](09-b-workshop-desktop.png) | Wide sidebar shell |
| [10-b-workshop-mobile.png](10-b-workshop-mobile.png) | 390px top navigation, workshop |
| [11-b-browse-mobile.png](11-b-browse-mobile.png) | 390px Browse tools view |

Screenshots were captured from the final post-build run. The desktop PNG width is 1423 for a 1440 CSS viewport and the mobile PNG width is 373 for a 390 CSS viewport because of the vertical scrollbar; the script asserts the CSS viewport and records both dimensions.

## Implementation notes

- `returnRequested` is the only new loan status; no historical migration was required because the status did not previously exist.
- `requestReturn` is borrower-only from `approved`, keeps the listing unavailable, and writes `approved → returnRequested`.
- `markReturned` is now lender-only from `approved`; borrower calls are rejected with zero writes.
- `confirmReturned` is lender-only from `returnRequested`, writes `returnRequested → returned`, and reuses the live/unoccupied availability rule.
- `cancel` still allows borrower-only pending cancellation and either participant for `approved` and `returnRequested`; cancellation from `returnRequested` restores availability under the same rule and records `fromStatus = returnRequested`.
- Participant query field whitelists and date contracts are unchanged.
- Active/History grouping filters the existing creation-descending server order; no new response field was added.
- The pending badge and summary derive from the existing `listIncoming` Convex subscription; no new notification system was introduced.

## Environment and limitations

- The production build was run only after precisely stopping the port-3000 LendLoop Next development process. The server was restarted with the full proxy chain (global-agent preload, `GLOBAL_AGENT_*`, `NODE_USE_ENV_PROXY`, `HTTP(S)_PROXY=127.0.0.1:7897`, `NO_PROXY`); final dev PID 14764 returned HTTP 200. A and B CDP browsers were not closed.
- One non-responsive stale tab on the A CDP browser was closed through the DevTools HTTP endpoint because Playwright's browser attachment hung on it. The Chrome process, cookies, sessions, and the remaining signed-in tab were untouched.
- The History group includes prior acceptance loan records (29 before this run; 35 and 41 after the two 2026-11-27 runs). Normal acceptance loan records were retained; no fixture was broadly deleted.
- Badge real-time behavior is proven from zero to one with A's page left open. No simultaneous multi-tab or load stress test is claimed.
- No real UTC-midnight wait was performed; submission-time behavior remains covered by deterministic helper tests.
- Deleted/occupied availability outcomes are deterministic contracts; no destructive soft-delete or occupied-state mutation was performed on real development fixtures.
- No commit, push, publication, admin, n8n, or CI work was performed.

## Independent re-review — PASS (2026-11-27)

A fresh `deepseek-flash` reviewer, separate from the implementation session, independently executed every required command and reviewed the state machine, verifier effectiveness, UI contract, and evidence. Verdict: **PASS**, no blocking finding.

Independent evidence produced by that review:

- `test-results/loans/2026-11-27T04-15-33.155Z/result.json` — 18/18, initialPendingCount=0, zero console/page/cleanup errors.
- `test-results/mutations/` latest reviewer run — 17/17 RED CONFIRMED; all 11 loan logs read individually: exit 1 plus target AssertionError, no `No tests found`, environment failure, or `INVALID RED`.
- `test-results/live-anonymous/2026-11-27T04-16-37.141Z.json` — anonymous PASS.
- `test-results/browser/2026-11-27T04-16-41.899Z/result.json` — 8/8 with `LENDLOOP_FORBIDDEN_LISTING_NAME` set (the pack's own baseline JSON is 7/7 without that variable; this is an assertion-count difference, not a discrepancy).
- Production build after stopping only the verified LendLoop dev process; full proxy-chain restart, final dev PID 24876, HTTP 200.

The reviewer explicitly confirmed: borrower-only `requestReturn` with no availability restore; lender-only `markReturned` and `confirmReturned`; participant cancellation from `returnRequested` with correct `fromStatus`; zero partial writes across the full illegal actor/state/action matrix; badge appearing from zero without reload; both one-step and two-step return paths in the same run; real DOM assertions for Active/History grouping and pagination; and public evidence free of emails, internal roles, and secrets.

### Non-blocking after-green suggestions

1. Active-group pagination (5 + Load more) is implemented, but the live script only asserted History pagination because no >5 Active scenario existed; add an Active>5 live assertion later.
2. After the counterparty changes a loan's state, the previous action's success message can remain visible (e.g. "Loan approved…" after Return pending); consider clearing stale messages on state/view change.
3. Badge real-time behavior is proven 0→1 only; decrement, multiple requests, and multi-tab behavior are untested.
4. Baseline assertion counts differ by environment variable (7/7 vs 8/8), which is expected and documented above.
5. Dev PID changed to 24876 after the reviewer's build/restart; environment notes here supersede earlier PIDs.

## Follow-up: global pending signal on Browse tools (2026-11-27)

During the user walkthrough, the user noted that the pending summary was only visible inside My workshop. The signal was lifted to the application shell:

- A signed-in user with pending incoming requests now sees the same yellow banner at the top of **Browse tools**, plus a count badge on the **My workshop** navigation item; `Review now` jumps directly to Incoming requests. Anonymous users see neither.
- Data comes from a shell-level `usePendingReviewCount` (`users.current` null/undefined ⇒ `listIncoming` skipped), with `users.ensure` mounted only under signed-in `Show`; browse and workshop banners never render simultaneously.

Verification: **19/19 real A/B assertions** (new: global banner appears without reload, nav badge count matches, Review now selects the Incoming tab), 57/57 contracts, anonymous live, A baseline, lint/typecheck/build all PASS. Evidence: `test-results/loans/2026-11-27T04-50-15.608Z/result.json`.

A fresh independent `deepseek-flash` reviewer returned **PASS** with no blocker (`test-results/loans/2026-11-27T04-46-49.616Z/result.json`). Its five non-blocking suggestions and their disposition:

1. `My workshop` exact-name selector could flake once the badge changes the accessible name — **fixed** (regex selectors in both verify scripts).
2. Review-now assertion did not prove the Incoming tab was selected — **fixed** (`aria-selected=true` asserted).
3. Nav badge count was not compared with the banner — **fixed** (counts asserted equal).
4. Banner and badge each subscribe to the full `listIncoming` for a count; a dedicated count query is a future optimization, not a correctness issue.
5. `EnsureProfile` failure is silent and could delay the first banner until workshop entry; low risk, noted.

## Follow-up: duplicate active-request prevention (2026-11-27)

The user walkthrough also asked whether one account can request the same tool repeatedly. Previously the backend allowed it. Rule added:

- A borrower may hold only one active loan (`requested` / `approved` / `returnRequested`) per listing; re-request is allowed after a terminal state. The mutation checks this before the availability guard so approved/return-requested duplicates also get a clear error.
- The public shelf now shows `Requested` / `On loan` / `Return pending` instead of another `Request this tool` action for that borrower.
- Multiple borrowers may still queue pending requests for one listing; non-conflicting requests stay queued (see the conflict auto-rejection follow-up below), and the mutation-time availability recheck still prevents double allocation.

Verification: **58/58 contracts** (new `LOAN-REQ-04`: duplicate rejection for all three active states with zero writes, re-request allowed for all three terminal states, other borrowers unaffected), **18/18 mutation-red** (new duplicate-guard removal probe), **20/20 real A/B assertions** using `Test Cordless Drill` as an isolated fixture (`test-results/loans/2026-11-27T05-06-05.461Z/result.json`), lint/typecheck/build PASS. The user's two manual Hammer requests were left untouched.

## Follow-up: conflict auto-rejection on approval (2026-11-27)

The user then specified the queue rule: approving a request must automatically reject other pending requests with truly conflicting windows, with advance warning, and a handoff where one loan's `endDate` equals another's `startDate` is exempt.

- Shared helper `loanRangesConflict` in `convex/lib/loanDates.ts`: overlap ⇒ conflict; handoff ⇒ exempt; two requests for the exact same single day ⇒ always conflict; a single-day loan followed by a request starting that day ⇒ exempt (user-approved).
- `approve` now returns `{ loanId, autoRejectedCount }`: in one mutation it approves, marks the listing unavailable, and rejects conflicting pending requests with per-loan audit events (lender as actor). Non-conflicting requests stay queued.
- Incoming cards warn `Approving this will auto-reject N conflicting requests.`; the approval message reports the actual count.
- Duplicate-active-prevention remains: one borrower can hold only one active loan per listing, so a multi-borrower live conflict demo would need a third test account (deterministic tests cover the full matrix).

Verification: **61/61 contracts** (new TXN-10 conflict/handoff matrix, TXN-11 same-single-day, DATE-11 helper boundaries, TXN-02 changed to non-conflicting double-allocation), **20/20 mutation-red** (new conflicting-not-rejected and handoff-treated-as-conflict probes; two initially invalid reds were fixed by assertion order and rerun), **20/20 real A/B assertions** (`test-results/loans/2026-11-27T05-28-09.497Z/result.json`), lint/typecheck/build PASS.

## Follow-up: conflict-preview cross-listing fix (2026-11-27)

The independent conflict-rule review returned **BLOCKED** after proving that the approval preview counted pending requests from *other* listings, while the server-side auto-rejection itself was correct. Fixes:

- Shared `findConflictingRequests` now filters by `listingId` and is used by both the mutation and the UI preview, so the hint and the actual `autoRejectedCount` cannot diverge.
- New `LOAN-DATE-12` (cross-listing requests never count) and a real A/B assertion that the Drill card shows no auto-reject hint when only Hammer requests conflict; `LOAN-TXN-10` now proves `autoRejectedCount=2` with two rejection events.
- Verifier hardening: requested-state waits before actions, and a fixture reset at startup that cancels only the target fixture's leftover active loans (user Hammer data untouched).
- Documentation: the old "approval does not auto-reject the queue" wording, stale 57/17/18 tables, and the 2026-11-25 historical rule now carry explicit superseded notes.

Verification: **62/62 contracts, 21/21 mutation-red, 21/21 real A/B assertions**, lint/typecheck/build PASS. Evidence: `test-results/loans/2026-11-27T05-56-02.921Z/result.json`, `test-results/mutations/2026-11-27T05-53-55.925Z-10c5d419/result.json`.

## Remaining gates

- Final user role-based and visual walkthrough of the real request → approval → return flow, including the two-step return and the new shell/pending signal.
