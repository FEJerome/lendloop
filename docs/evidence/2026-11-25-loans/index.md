# Loans implementation evidence — 2026-11-25

> Status: **independent loans code/verification gate PASS**. The first independent review returned BLOCKED with four after-green findings; focused independent re-review confirmed all four closed with no new blocker. Final user role/visual approval remains pending. The independent rerun passed **52/52 contracts, 14/14 mutation-red checks, 11/11 real A/B assertions**, lint, TypeScript, production build, audit, anonymous regression, and the A baseline.
> Scope: real loan requests, approval/rejection, pending and approved cancellation, return, availability changes, audit events, three workshop views, and frontend/backend UTC date validation.
> Outside scope: n8n, notifications, admin UI, listing editing/deletion UI, production deployment, commit, and publication.

## First independent review — preserved verdict

The independent reviewer ran the requested verification scope between 18:33 and 18:43 on 2026-11-25. The reviewer did not modify source, tests, documentation, or development data beyond the normal acceptance-script loan records.

Independent results before remediation:

- `npm test`: **4 files, 48/48 PASS**.
- `npm run test:mutations`: **12/12 RED CONFIRMED**; the reviewer inspected all six loan logs and confirmed target assertion signatures rather than generic nonzero exits.
- ESLint, TypeScript, and production build: **PASS**.
- `npm audit`: **0 vulnerabilities**.
- Anonymous live regression and the signed-in A baseline: **PASS**.
- Real A/B acceptance: **10/10 PASS**, with zero console/page/cleanup errors.
- The reviewer stopped only the verified LendLoop development process before build and restored it with the required proxy chain; final dev/A/B endpoints returned HTTP 200.

The verdict was nevertheless **BLOCKED**, because green execution did not cover four contract gaps:

1. **Medium — acceptance blocker:** advancing start beyond the existing end updated `min` but did not immediately show the required product-owned inline range error. The old browser check only caught the error after another submit.
2. **Medium — correctness:** return feedback always announced public availability, even when a deleted listing or another approved loan correctly prevented restoration. Approved-cancel feedback also needed to distinguish the actual result.
3. **Low — data minimization:** participant queries spread the complete loan document, exposing internal participant/timestamp fields beyond the display-field contract. Third-party isolation itself was correct.
4. **Medium — verification coverage:** the 48 tests did not execute the complete actor/state/action negative matrix. Missing cases included every uninitialized-profile transition, several non-lender/third-party/admin actions, unavailable/deleted requests, complete terminal matrices, deleted approved-cancel, occupied return/cancel, exact reject/pending-cancel events, and zero-write assertions for every invalid date. The double-allocation test was sequential, not a true concurrency test.

The reviewer independently confirmed the server-derived participant IDs, participant/admin guards, mutation-level atomicity, availability recheck, strict soft-deletion checks, UTC real-calendar validation, and audit-event boundaries. No high-severity server authorization defect was reported.

## Focused independent re-review — PASS

The same independent reviewer reran the focused remediation scope and returned **PASS** on 2026-11-25. This is the independent loans code/verification gate only; it does not replace user role/visual approval or claim that the complete LendLoop project, admin, or n8n is finished.

Actual independent commands and results:

- `npm test`: **4 files, 52/52 PASS**, including 27 loan tests.
- `npm run test:mutations`: **14/14 RED CONFIRMED**. The reviewer read all eight loan mutation logs and confirmed exit 1 with each target assertion; no `INVALID RED` or environment failure. Evidence: `test-results/mutations/2026-11-25T11-04-29.982Z-4d46d877/`.
- `npm run lint`, `npm run typecheck`: **PASS**; `npm audit`: **0 vulnerabilities**.
- The reviewer verified and stopped only the LendLoop Next development process before `npm run build`: **PASS**, no cache warning. The required proxy chain was restored and HTTP 200 confirmed.
- `npm run verify:loans`: **11/11 PASS**, zero console/page/cleanup errors. Evidence: `test-results/loans/2026-11-25T11-07-38.429Z/result.json` and six screenshots in that directory.
- `npm run verify:live:anonymous`: **PASS**, four public rows, exact six-field whitelist, anonymous current=null, and actual protected `error.data=Not authenticated`. Evidence: `test-results/live-anonymous/2026-11-25T11-08-26.752Z.json`.
- Signed-in A baseline: **8/8 PASS**, zero console/page/cleanup errors. Evidence: `test-results/browser/2026-11-25T11-08-44.625Z/result.json`.
- Final dev/A/B endpoints returned HTTP 200. No listing was added, no session was cleared, and normal acceptance loan records remain.

The reviewer confirmed each original finding closed: immediate start-change feedback without another submit; truthful pending/restored/deleted/occupied availability results and messages plus the false-public mutation; exact participant keys and the overexposure mutation; and complete requested/approved/terminal negative matrices with deep unchanged snapshots. No new authorization, state, atomicity, UTC date, or product-feedback blocker was found.

## Remediation implemented

- Start changes now preserve the end value, immediately update its `min`, and immediately show `End date must be on or after the start date.` when the existing range becomes invalid. Correcting the range clears only that range error.
- `cancel` and `markReturned` now return the actual `availabilityRestored` result from the mutation. UI feedback distinguishes pending cancellation, restored availability, and a listing that was not returned to the public shelf.
- Participant queries explicitly return only `_id`, `listingId`, `startDate`, `endDate`, `status`, the public listing summary, and `counterpartyName`.
- Deterministic tests now include exact response-key assertions, every malformed calendar component with zero loan/event writes, unavailable/deleted request rejection, all four transitions for uninitialized profiles, table-driven requested/approved/terminal actor/action matrices with loan/listing/event snapshots, deleted and occupied cancel/return, and exact actor/fromStatus/event-count checks.
- Pure UI-feedback contracts cover restored, deleted/occupied, and pending-cancel messages. Real browser acceptance covers immediate start-change feedback and truthful restored-availability messages.

## Deterministic and static verification after remediation

- **4 test files, 52/52 tests passed**: the existing 25 identity/listing tests plus 27 loan request/date/authorization/state/transaction/UI-feedback tests.
- **14/14 mutation-red checks passed**: the original 12 plus participant-field overexposure and false public-availability feedback.
- Every mutation log requires a defect-specific assertion signature. An intermediate remediation run correctly rejected two logs as `INVALID RED` after assertion wording changed; the signatures were repaired and the complete suite was rerun to 14/14. Neither invalid log was counted as a valid red proof.
- ESLint and TypeScript passed.
- Production build passed with the development server stopped; the final remediation build reported no webpack cache warning.
- `npm audit` reported **0 vulnerabilities**.
- The development server was restarted with its required proxy chain and returned HTTP 200.

## Real A/B browser acceptance after remediation

Command:

```bash
npm run verify:loans
```

Final independent post-build result: [loans-result.json](loans-result.json).

The script used the real signed-in A/B Chrome profiles and an isolated anonymous context. It did not close the persistent browsers or clear sessions.

| Assertion | Result |
|---|---|
| Anonymous target listing is available and request area is absent | PASS |
| Past start shows a product-owned inline error without success | PASS |
| Advancing start immediately preserves end, updates `min`, and shows an inline range error without a write | PASS |
| End minimum follows start and reversed range is rejected inline | PASS |
| Same-day valid request appears once in My requests | PASS |
| A approves B and public availability is removed | PASS |
| B returns, public availability is restored, and the success message matches that result | PASS |
| A rejects a pending request without changing availability | PASS |
| B cancels a pending request with unchanged-availability feedback | PASS |
| Approved cancellation restores availability with matching feedback | PASS |
| Request views fit 390px without horizontal overflow | PASS |

Console errors, page errors, and cleanup errors: **0**.

## Date evidence

The invalid-request capture shows the real current UTC basis, the past date, and the product-owned inline error:

- [Past-start inline validation](01-invalid-past-date.png)

The acceptance script also verifies that:

- start input `min` equals the real current UTC day;
- changing start updates end's `min` and immediately exposes a newly invalid retained end value;
- reversed future dates are rejected;
- the same current UTC day is accepted for a single-day loan;
- invalid submissions create no success state or loan row;
- direct backend date validation covers every malformed calendar component and a submission-time/midnight helper case.

## Role and state evidence

- [B's requested loan](02-b-requested.png)
- [A's incoming request](03-a-incoming-requested.png)
- [A after approval](04-a-approved.png)
- [B after return with availability feedback](05-b-returned.png)
- [B's request history on a narrow viewport](06-b-mobile-requests.png)

The final screenshots were manually reviewed for visible validation, clear workshop tabs, state-appropriate actions, next-step feedback, and narrow-screen layout. The small Next.js development indicator is development chrome, not product UI.

## Anonymous regression

Result: [anonymous-result.json](anonymous-result.json).

- Four public synthetic listings remained after the final return/cancellation paths.
- Public rows retained the exact six-field whitelist.
- Anonymous `users.current` returned `null`.
- Anonymous `listMine` and `create` rejected with actual `error.data = Not authenticated`.

## Implementation boundaries and remaining limitations

- `lenderId` is assigned from the listing owner at request creation and indexed with `by_lender`.
- Participant IDs are never accepted from the browser; participant query responses use an exact display-field whitelist.
- Approval, listing allocation, and event insertion are atomic.
- Multiple pending requests do not auto-reject; an unavailable listing cannot be approved again. **Superseded on 2026-11-27: approval now auto-rejects truly conflicting pending requests (handoff-exempt); see the 2026-11-27 UX evidence pack.**
- Return/cancellation restores availability only for a live, unoccupied listing, and the mutation result drives the UI message.
- `loanEvents` are audit records, not notification receipts. No n8n or notification-success claim is made.
- Double-allocation evidence proves the mutation-time availability recheck and sequential double-allocation rejection; it is **not** a true concurrency stress test.
- No real UTC midnight wait was performed. Submission-time clock behavior is covered by deterministic helper tests and code review.
- Deleted/occupied availability results and their UI messages are covered deterministically; no destructive soft-delete or occupied-state browser mutation was performed on real development fixtures.
- Test loans and existing synthetic listings remain in development data; no broad deletion or session reset was performed.

## Remaining gates

- Final user role-based and visual walkthrough of the actual request → approval → return flow.
- No commit, push, public release, or CI claim has been made.
