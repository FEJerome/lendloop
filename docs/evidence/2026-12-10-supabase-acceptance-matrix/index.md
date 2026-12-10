# Supabase/PostgreSQL Acceptance Matrix — 2026-12-10

> Purpose: show how the existing LendLoop requirements are satisfied by the `supabase-postgres` branch. Every claimed result links to a reproducible suite or dated evidence pack. This matrix is a map, not a replacement for the raw records in `docs/verification.md`.

## 1. Requirements-to-evidence map

| Requirement area | Implementation proof | Independent/runtime evidence |
|---|---|---|
| Public brand, tagline, read-only shelf | Existing LendLoop UI preserved | Anonymous desktop/mobile browser baseline; zero console errors |
| Public fields exclude owner/private data | Column grants + `list_public_listings` RPC returns exactly six fields | Anonymous `owner_id`/`deleted_at`/`created_at`/`select=*` all rejected; real PostgREST checks |
| Newest-first public catalog | Database orders by private `created_at` without exposing it | Real RPC ordering test and field-shape assertions |
| Sign-up/sign-in/session/sign-out | Supabase Auth + SSR cookie refresh + registration profile trigger | Real GoTrue users/JWTs; production UI login; anonymous/current-profile behavior |
| Publish listings with category/condition/description | `create_listing` RPC with server-side validation | Real form creation plus RPC boundary/validation tests |
| Owner-scoped My listings | `list_my_listings` derives owner from `auth.uid()` | A/B owner isolation in browser and real RLS/RPC tests |
| Browse and filter categories | Ordered public RPC with optional category | Every category checked in the repeatable browser baseline and database tests |
| Loan request with UTC dates | `request_loan` with date-only PostgreSQL fields and full server validation | Real A/B request plus past/reversed/one-year/90-day rejection tests |
| Duplicate/self borrowing prevention | RPC checks + partial unique index | Anonymous/self/duplicate negatives and concurrent request probes |
| Approve/reject/cancel | Transactional RPCs with actor/state/ownership checks | Full real A/B flows and actor/state matrix |
| No double allocation | Loan/listing row locks and availability recheck | Real concurrent approvals: one success, one availability rejection |
| Conflict and handoff semantics | Same-listing overlap handling inside approval transaction | Conflict, handoff, same-day, cross-listing, and auto-rejection notification tests |
| Two-step and direct return | `request_return`, `confirm_returned`, `mark_returned` | Real A/B return-request/confirm and lender direct-return flows |
| Listing availability restoration | Same-transaction listing restoration rules | Public availability removed/restored in browser and database tests |
| Active/History and pagination | Existing grouping, collapsed history, five-row Load more | Real browser history/pagination assertions, including late-decided fixtures |
| Actionable badges | Participant queries + Realtime invalidation + polling/visibility fallback | B request raises A badge without reload; return-pending included |
| Admin all loans/listings/users | Admin RPCs with `is_admin()` | Admin browser sections plus non-admin/anonymous RPC and UI rejection |
| Soft delete with retained history | `admin_soft_delete_listing` preserves loans/events | Real synthetic listing soft delete disappears publicly and remains in admin history |
| Trusted Lender | Admin-only RPC | Database allow/deny and self-elevation tests |
| Global daily/once reminder policy | Admin settings + singleton policy + n8n filtering | Real daily same-day and once runs produce zero duplicate effects |
| Function-level RBAC | RLS, explicit grants, caller checks in every security-definer RPC | Anonymous, cross-user, non-admin, direct-write, and self-elevation negatives |
| Migration reproducibility | Versioned SQL migrations, no dashboard-only state | Nine migrations applied from an empty database and again in a clean clone |
| Request notifications | Server mutation → canonical payload → HMAC → n8n → deterministic log → receipt | Real requested/approved/returned logs and exactly matching receipts |
| Auto-rejection notifications | `notificationsFromLoanMutation` expands primary and nested rejection events | Unit, real RPC adapter, and production mutation-path tests |
| Overdue reminders | `overdue_digest` + policy filter + deterministic receipt | Real overdue log/receipt; daily and once zero-repeat runs |
| Signature/replay protection | HMAC-SHA256, timestamp window, timing-safe comparison | Replay 200 with zero new effect; wrong/stale signatures 401 with zero writes |
| Notification recovery | `loan_events` + pending query + deterministic receipts | Real n8n outage followed by one recovery log and one receipt |
| Retry and error visibility | Bounded retry configuration + linked Error Handler | Two production groups of exactly three HTTP 500 attempts two seconds apart, with error logs |
| Duplicate prevention after receipt failure | Deterministic per-event/per-day mock files overwrite instead of append | Failed execution and independent rewrite each keep one line; restored run has one receipt |
| Desktop and mobile UX | Existing application shell plus responsive admin tables | 1440/390 browser checks; admin main 1180px and contained 341/600px table scroll; owner visual approval |
| AI use and delivery record | Updated `AI-USAGE.md` with decisions, failures, and evidence boundaries | Independent slice reviews and final version-candidate GO |

## 2. Verification layers and actual totals

| Layer | Actual result |
|---|---|
| Deterministic application/frontend tests | **94/94 PASS** |
| Frontend mutation-red probes | **18/18 RED CONFIRMED** |
| Real PostgreSQL/JWT integration tests | **50/50 PASS** |
| Database defect probes | **5/5 PASS**, followed by **50/50** again |
| Real two-user browser A/B | **28/28 PASS** |
| Clean clone | Same **94/18/50/5** groups plus lint, typecheck, and production build |
| Final version-candidate review | **GO**, zero remaining blocking findings |
| Owner visual review | **PASS** |

These are not interchangeable counts: unit tests prove application logic, real database tests prove Auth/JWT/RLS/RPC behavior, browser tests prove the user workflow, and n8n live checks prove the automation boundary.

## 3. Why independent review matters here

The implementation did not pass by simply reusing the original green report. Fresh reviewers found and forced fixes for:

- five real automation RPC contract mismatches;
- public-catalog ordering without timestamp access;
- admin desktop and mobile overflow;
- a browser verifier that assumed one category was empty;
- duplicate mock effects after receipt failure;
- stale generated fault-route artifacts and inconsistent execution descriptions.

The final review then rechecked those findings and issued GO. This demonstrates that the verification process can detect both implementation defects and misleading evidence.

## 4. Remaining honest boundaries

- The natural 06:00 UTC trigger was not awaited; the same overdue workflow was executed through n8n's real UI runner.
- Realtime was supplemented by the verified polling/visibility fallback; the 15-second badge requirement is proven without depending on a single transport.
- No hosted deployment, real production users, production incident history, performance-at-scale claim, or GDPR/HIPAA compliance claim is made.
- The optional partner-feed increment is not part of this completed core and is not claimed.
- Production hardening remains documented in `production-notes.md`: rate limits, backups/restore drills, hosted secret management, pagination at scale, and stronger queue leasing.

Within the original take-home's required scope and the approved alternative-backend scope, the implementation is complete and suitable for branch push and portfolio presentation. The boundaries above describe production operations, not missing take-home functionality.
