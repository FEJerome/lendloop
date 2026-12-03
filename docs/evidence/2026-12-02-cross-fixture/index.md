# Cross-fixture live verification and verifier hardening — 2026-12-02

> Status: implementation self-check **PASS** on the final environment, and independent focused re-review **PASS** (fresh K3 High background `LendLoop-跨fixture窄复验-02`, separate from implementation; no blocking finding). Final user role/visual approval remains pending.
> Scope: the 2026-11-28 cross-fixture `verify-loans.mjs` rework finally passing end to end, fixture-reset structural fixes, History pagination assertion fix, and dependency security overrides.
> Outside scope: admin, n8n, CI, commit, push, publication. Convex CLI deploy key is currently 401; the cloud dev backend is unchanged since the 2026-11-27 fix (source mtimes predate the last deployed PASS), and no function push was required or performed.

## Commands and results (final environment, all rerun after the dependency overrides and dev restart)

| Command | Result | Detail |
|---|---|---|
| `npm test` | **PASS** | 4 files, **62/62** contracts |
| `npm run test:mutations` | **PASS** | **21/21 RED CONFIRMED** with defect-specific signatures |
| `LENDLOOP_LOAN_LISTING_NAME="Test Cordless Drill" npm run verify:loans` | **PASS** | **23/23** real A/B assertions, 0 console/page/cleanup errors |
| `npm run verify:browser` | **PASS** | **7/7** signed-in A baseline assertions, 0 console/page/cleanup errors |
| `npm run verify:live:anonymous` | **PASS** | 4 public rows, exact six-field whitelist, `currentUser: null`, protected `error.data = Not authenticated` |
| `npm run lint` / `npm run typecheck` | **PASS** | No warnings, errors, or diagnostics |
| `npm run build` | **PASS** | Run only after precisely stopping the port-3000 Next dev process; dev restarted with the full proxy chain, final HTTP 200 |
| `npm audit` | **PASS** | **0 vulnerabilities** after the overrides below |

Final machine-readable results: [loans](loans-result.json), [mutation-red](mutation-result.json), [A baseline](browser-result.json), [anonymous](anonymous-result.json). Screenshots 01–11 are in this pack.

## What was broken and how it was fixed

The 2026-11-28 cross-fixture rework had failed twice (`test-results/loans/2026-11-28T00-45-55.668Z/`, `2026-11-28T00-47-15.771Z/`); both FAIL records are preserved. On 2026-12-01/02 the verifier — not the product — was found to have four structural defects, fixed in `scripts/verify-loans.mjs`:

1. **Active pagination blind spot in `resetFixtureLoans`**: Active renders five rows per page, so the old reset only ever inspected the currently rendered page. The reset now expands every Active `Load more` page before reading or asserting.
2. **Stale-tab DOM race**: the shared `.loan-group, .loan-empty` wait could resolve against the previous tab's DOM. All reset reads are now anchored on the target tab's own panel (`#panel-borrowing` / `#panel-incoming`).
3. **Substring matching**: `hasText: "Ab"` could match counterparties or other row text. Rows now match by exact heading (`fixtureRows`), and the `has` locator is page-rooted — a group-container-rooted `has` can never match inside a single row and silently matched nothing on the first 2026-12-02 run.
4. **History pagination assertion**: History orders by request creation time, so the Ab loan (requested early, rejected late in cleanup) lands beyond History page one. `newestHistory` now pages until the fixture row is found.

The default fixture was also changed from `Walkthrough A Hammer` to `Test Cordless Drill` so that a missing environment variable can never make the reset touch the user's manual Hammer records.

## New real A/B assertions (23 total)

- **Cross-listing setup**: B holds a real pending request on `Ab` before the Drill request; A's Incoming list shows it.
- **Approval preview**: neither the Drill card nor the Ab card counts the other listing's pending request as a conflict (real same-window cross-listing data).
- **Cross-listing cleanup**: A rejects the Ab request at the end; the rejection appears in both A's and B's History (paged assertion) without changing the Drill outcome.
- The remaining 20 assertions cover the anonymous surface, date inline errors, duplicate prevention, real-time badge/summary/global banner/Review-now, approval and public availability, two-step and one-step returns, rejection, pending/approved cancellation, Active/History governance with 5-row pagination, and 1440px/390px navigation without overflow.

`fixtureReset=true` on the 2026-12-02T03-40-00 run proves the repaired reset really cancelled a leftover Ab request; the final PASS run needed no reset (`fixtureReset=false`, no leftover active fixtures).

## Dependency security overrides

`npm audit` reported 4 new vulnerabilities (1 critical, 3 high) disclosed after 2026-11-27:

- `cross-spawn` ≤7.0.6 — Windows batch command injection (GHSA-ghv9-86vm-4v8m). No 7.x patch exists; overridden to **8.0.0** (eslint's only consumer path verified by lint/test rerun).
- `ws` 8.0.0–8.22.2 — memory-exhaustion DoS via automatic pongs (GHSA-37g9-w4hg-h9qr). Overridden to **8.23.1**. The `npm audit fix --force` suggestion (downgrade convex to 1.31.7) was **rejected**; convex stays at **1.51.0**.

Post-override audit: **0 vulnerabilities**; full contract/mutation/live suites rerun green on the overridden tree.

## Independent focused re-review — PASS (2026-12-02)

A fresh K3 High reviewer (`LendLoop-跨fixture窄复验-02`, agentId `67ffc743`), separate from the implementation session, independently reran every command and reviewed the diff. Verdict: **PASS**, no blocking finding.

Independent evidence produced by that review:

- `test-results/loans/2026-12-02T03-54-50.104Z/result.json` — 23/23, zero console/cleanup errors; the History pagination path was genuinely exercised (History total 139, Ab beyond page one).
- `test-results/mutations/2026-12-02T03-53-51.409Z-d3960e75/` — 21/21 RED CONFIRMED; no `No tests found`/environment failures; four loan-critical logs spot-checked for their exact failure signatures.
- `test-results/browser/2026-12-02T03-56-06.167Z/result.json` — 7/7 A baseline; `test-results/live-anonymous/2026-12-02T03-56-28.616Z.json` — anonymous PASS.
- Stop-build-restart cycle executed by the reviewer: previous dev PID precisely identified and stopped, production build PASS, full proxy-chain restart, final dev HTTP 200 with real content. Reviewer screenshot check of `04-a-approved.png`: Drill Approved while the same-window Ab request stays Requested, no auto-reject hint on either card.

Non-blocking notes (4): the post-reset disappearance wait uses a document-level selector (safe today because only the active tab's panel is mounted); the backend's listingId filter inside `findConflictingRequests` is redundant for the indexed mutation path but required for the UI preview; `conflictsFor` computes an unused count for unavailable listings (negligible); and the reviewer explicitly confirmed approve's availability guard matches the UI and convex was not downgraded.



## Environment and limitations

- A and B Clerk sessions expired over the 2026-12-01/02 window and were re-authenticated by the user in the persistent browsers; no cookie/session clearing was performed at any point.
- Two intermediate 2026-12-02 FAIL runs (03-38-16 locator-rooting defect, 03-40-00 History pagination defect) remain in `test-results/loans/` alongside the final PASS (03-47-02). The user's Hammer active request and all historical loan records are untouched; History totals grow only by new acceptance loans.
- Convex CLI `deploy key` is 401 (expired). No push was needed: `convex/` sources last changed 2026-11-27 13:43, before the deployed 2026-11-27 PASS runs. Re-authentication by the user is required before any future function push.
- No true UTC-midnight wait, no simultaneous multi-tab stress, no third-account multi-borrower live conflict demo (deterministic contracts cover that matrix).
- No commit, push, publication, admin, n8n, or CI work was performed.
