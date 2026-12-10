# LendLoop Supabase/PostgreSQL Implementation Contract

> Status: implementation started on the `supabase-postgres` branch. The `main` branch remains the complete Clerk/Convex Fluence take-home. This document is the execution contract for the alternative implementation; verification claims belong in `docs/verification.md` only after commands have actually run.

## 1. Goal and boundaries

Build a complete second implementation of LendLoop using Next.js, TypeScript, Supabase Auth, PostgreSQL, SQL migrations, row-level security, transactional database functions, and self-hosted n8n.

The two implementations are parallel product backends:

- `main`: Clerk + Convex, preserved as the original delivered take-home.
- `supabase-postgres`: Supabase Auth + PostgreSQL, maintained as a complete alternative implementation.

The Supabase implementation must stand on its own: a clean clone of this branch must contain every migration, configuration template, test, workflow export, and setup instruction needed to run it locally.

Explicit current boundaries:

- Local Supabase/Docker only until separately approved.
- No hosted Supabase project, application deployment, branch push, public announcement, or external job application is implied by implementation work.
- No real user data, production claims, or compliance claims.
- No rewriting of the original implementation's commits or historical verification record.

## 2. Required functional parity

The alternative implementation must preserve the required behavior in `docs/requirements.md`, including:

1. Anonymous public shelf with an explicit safe field set and no private owner identity.
2. Supabase sign-up/sign-in and persistent sessions.
3. Authenticated listing creation and category filtering.
4. My listings, My requests, and Incoming requests.
5. Complete loan state machine, including cancellation, two-step return, and lender direct return.
6. Date validation, one-year start ceiling, 90-day span ceiling, and duplicate-active prevention.
7. Conflict-aware approval, listing allocation/restoration, and atomic audit events.
8. Active/History grouping, five-row pagination, actionable badges, and responsive navigation.
9. Admin all-loans view, soft deletion, Trusted Lender, and global overdue policy.
10. Request notifications, daily/once overdue reminders, idempotent receipts, retries, and the error workflow.
11. Existing F1/F2/F4/F5 behavior and desktop/390px usability.

The original implementation is the behavioral reference, not a source of Supabase or RLS claims. Any deliberate semantic difference must be recorded here and approved before implementation.

### Recorded implementation decisions and semantic differences

Approved by the planning desk (LL-SUPA-001) and implemented on the `supabase-db-rls` branch:

1. **Profiles are created by an `auth.users` registration trigger**, not by a lazy ensure mutation. There is no `ensure_profile` RPC and no window where an authenticated user lacks a profile. The trigger never assigns `admin`/`trusted_lender`; signup metadata cannot inject them.
2. **The public field whitelist is column-level grants + RLS, with no view.** `anon`/`authenticated` may SELECT exactly `id, name, category, condition, description, status` on `listings`, limited to available, non-deleted rows. `owner_id`, `deleted_at`, `created_at` are unreadable at the database permission layer; public queries must name the six columns explicitly (`select=*` fails).
3. **Admin bootstrap is `scripts/bootstrap-admin.mjs`** driven by `ADMIN_SUPABASE_USER_IDS` (the `ADMIN_CLERK_USER_IDS` counterpart). It synchronizes promote/demote when run — it does not re-evaluate per request or per login; re-run it after an allowlisted user's first sign-up. Users can never self-promote.
4. **Every notification-producing loan mutation RPC returns the canonical notification payload** for its event(s) (`event_id`, `loan_id`, `type`, `listing_name`, `recipient_profile_id`, `recipient_display_name`, `message`). Recipient rule: `requested`/`returnRequested` → lender; `approved`/`rejected`/`cancelled`/`returned` → borrower. The Next.js server dispatches outbound notifications from these return values instead of re-reading recipient data through restricted RLS.
5. **Notification recovery without an outbox table**: `loan_events` is the source of truth, `automation_receipts` (`notify:{eventId}`) the deterministic dedupe guard. `pending_notification_events(p_limit, p_min_age)` and `get_notification_event(p_event_id)` (service_role only) let n8n compensation polling re-fetch unreceipted events; the default 10-minute minimum age lets the immediate dispatch path win races. Absolute zero duplicate mock-log lines under concurrency is not claimed; business effects and receipts are idempotent.
6. **`public.loans` is in the `supabase_realtime` publication** as an invalidation signal only (frontend keeps a polling fallback). RLS is unchanged: subscribers only receive events for rows their own SELECT policy admits.
7. **Types**: loan dates use the PostgreSQL `date` type (malformed dates are rejected at cast time rather than by regex, so the exact error wording differs from Convex; the accept/reject behavior matches, including the one-year start ceiling and 90-day span). Timestamps are `timestamptz` serialized as ISO strings instead of Convex millisecond numbers. RPC JSON payloads use snake_case keys; the application layer maps them to the canonical camelCase wire fields (`eventId/loanId/type/listingName/recipientDisplayName/message` for notifications).
8. **Local config** uses the CLI 3.5.0 `supabase/config.jsonc` format with `api.auto_expose_new_tables = false`; every grant is explicit and versioned in migrations.


## 3. Target architecture

```text
Browser
  |
  | Supabase Auth session
  v
Next.js App Router / TypeScript
  |
  | per-request user-scoped Supabase client
  v
PostgreSQL
  |-- RLS and explicit grants
  |-- transactional RPC functions
  |-- constraints, indexes, audit events
  |-- automation receipts
  ^
  | HMAC-verified automation endpoints on the server
  v
Self-hosted n8n
```

### Identity and access

- Supabase Auth replaces Clerk in this branch.
- `profiles.id` references `auth.users.id`; authentication identity comes from `auth.uid()`, never from a client-supplied user id.
- Admin promotion is controlled by a server-side bootstrap/admin mechanism. Users cannot edit their own role or trusted-lender flag.
- Browser and ordinary server requests use a user-scoped client. A service-role key must never reach the browser or bypass RLS for ordinary user actions.
- Service-role access, if needed, is limited to narrowly scoped server-side automation or ingestion after request authentication and validation.

### Reads and RLS

- Every exposed base table has RLS enabled and explicit policies.
- Public listing responses expose only approved fields. A view must use the correct `security_invoker` behavior or be replaced by a controlled RPC; a view must not accidentally bypass base-table RLS.
- Personal loans and events are visible only to participants, with a separately verified admin path.
- Direct table writes that could bypass the state machine are denied by grants, RLS, or both.
- Anonymous, cross-user, non-admin, and privilege-escalation cases are executable tests, not just policy review.

### Transactional writes

Complex transitions use PostgreSQL RPC functions with explicit caller, role, ownership, current-state, and resource checks:

- loan request, approval, rejection, cancellation;
- return request, confirmation, and direct lender return;
- admin soft delete, Trusted Lender, and reminder policy;
- idempotent automation write-backs.

Each function must preserve atomicity across the loan, listing availability, conflicting requests, and audit events. Privileged functions need a fixed safe `search_path`, the minimum necessary execute grants, and tests proving that their elevated privileges cannot be abused.

## 4. Database model and migrations

The PostgreSQL model covers the existing Convex tables:

- `profiles`
- `listings`
- `loans`
- `loan_events`
- `app_settings`
- `automation_receipts`

All schema, constraints, indexes, functions, grants, and RLS policies must be reproducible from versioned files under `supabase/migrations/`. Dashboard-only state is not accepted. Seed data must be synthetic and separate from migrations.

Required invariants include:

- No self-borrowing.
- One active loan per borrower per listing.
- Valid UTC date-only ranges and ceilings.
- Approval rechecks current availability.
- Only genuinely overlapping requests conflict; handoff dates remain allowed.
- Returned, rejected, and cancelled loans are terminal.
- Soft deletion retains loan and audit history.
- Receipt keys are unique and deterministic.

## 5. Next.js integration

- Preserve the existing App Router product experience unless a change is required by Supabase Auth.
- Use the currently installed Next.js documentation before changing server/client boundaries, middleware/proxy, cookies, or route handlers.
- Server rendering and mutations must use the request's actual Supabase session and correctly refresh cookies.
- Middleware/proxy is session plumbing, not the authorization boundary.
- UI controls reflect permission but never establish it.
- Existing feedback, pagination, badges, overflow handling, keyboard behavior, and responsive layouts must not regress.

## 6. Automation

Retain three exported n8n workflows:

1. Request notifications.
2. Overdue reminders.
3. Error handler.

The replacement server endpoints must preserve:

- HMAC-SHA256 verification in both directions;
- timestamp/replay validation;
- deterministic idempotency keys;
- daily and once policies without duplicate same-day effects;
- bounded retries and visible error handling;
- mock logs only, with no real notification provider;
- no secrets in source, exported JSON, screenshots, or committed logs.

Live verification must include the real happy path, replay, wrong signature, stale timestamp, forced failure, retry count, and restoration of the failure configuration.

## 7. Optional partner-feed increment

Only after the complete core implementation is verified, a small independently scoped feed-ingestion slice may be added. It must not delay the core delivery or the Serendy response.

Its contract is:

- source plus external id uniqueness;
- import batches and rejected-row records;
- normalization/change detection;
- replay with zero duplicate business effects;
- malformed rows isolated without silently dropping them or blocking valid rows;
- reconciled input/inserted/updated/rejected counts.

## 8. Verification strategy

Verification has three layers:

1. Deterministic database/application contracts, including real local PostgreSQL RLS/RPC tests with anonymous and multiple authenticated identities.
2. Mutation-red or equivalent defect probes proving that important tests can fail.
3. Real browser A/B, admin, anonymous, responsive, and n8n live verification.

The original Convex tests may be used as a behavioral checklist, but a test that merely mocks Supabase is not evidence that PostgreSQL RLS or RPC works. Final counts come from actual output; no target count justifies meaningless tests.

A clean-environment review must be able to run at least:

```bash
supabase start
supabase db reset
npm install
npm test
npm run lint
npm run typecheck
npm run build
```

Additional live commands may be added for database integration, browser, and automation suites. README commands must be tested rather than copied from another implementation.

## 9. Delivery gates

- Implementation self-check and independent re-review for the database/authorization slice.
- Implementation self-check and independent re-review for the integrated application and automation.
- A final zero-context review from a clean clone of `supabase-postgres`.
- Owner visual walkthrough before the branch is presented as complete.
- No push, deployment, publication, or external use without separate owner approval.
- After the alternative implementation is complete, `main` may receive only a small README pointer to this branch; no Supabase business code is merged into `main`.

## 10. Honest capability boundary

This implementation can demonstrate current Supabase/PostgreSQL design and delivery ability. It does not by itself establish historical production usage, real production users, production incident response, backup/restore drills, zero-downtime migrations, or GDPR compliance. Those topics require separate factual evidence.
