# Supabase/PostgreSQL Architecture

> Current architecture for the `supabase-postgres` branch. The original Clerk/Convex architecture remains in the `main` branch history. Runtime verification is recorded in `docs/verification.md`; design statements here are not substitutes for test evidence.

## 1. System shape

```text
Browser / Next.js client components
      |
      | Supabase Auth session + publishable key
      |
      |-- ordinary reads and listing/profile/admin RPCs
      v
Supabase Auth + PostgreSQL
      |
      | user-scoped RPC through Next.js mutation route handlers
      | (loan mutations only)
      v
Transactional PostgreSQL functions
      |
      | committed notification payload
      v
Next.js notification dispatch
      |
      | HMAC-SHA256 over loopback
      v
Self-hosted n8n (Docker)
      |
      +--> mock notification/reminder logs
      |
      +--> pending-notification recovery and overdue schedules
              |
              | HMAC-verified service-role automation routes
              v
           PostgreSQL receipts and reminder state
```

No public tunnel is required locally. Next.js reaches n8n through the host loopback address; n8n reaches Next.js through `host.docker.internal`.

## 2. Responsibilities

### Next.js / TypeScript

- Renders the public, authenticated, and admin experiences using App Router.
- Keeps the existing client-side product interactions and adds Supabase session state.
- Refreshes Auth cookies in `src/middleware.ts`; middleware is session plumbing, not the authorization boundary.
- Uses request-scoped server clients for loan mutation route handlers.
- Dispatches every committed loan notification, including approval auto-rejections.
- Exposes HMAC-verified `/api/automation/*` handlers for n8n.

### Supabase Auth

- Provides email/password sign-up, sign-in, persistent sessions, and sign-out.
- Creates a profile through an `auth.users` trigger at registration.
- Supplies `auth.uid()` to PostgreSQL RLS and RPC functions; client-supplied user ids are never trusted.
- The admin allowlist is synchronized only by the controlled `bootstrap:admin` script.

### PostgreSQL

Stores six business tables:

- `profiles`
- `listings`
- `loans`
- `loan_events`
- `app_settings`
- `automation_receipts`

Versioned migrations define constraints, indexes, functions, grants, RLS, and the Realtime publication. `api.auto_expose_new_tables=false` prevents accidental Data API exposure.

### n8n

- Receives immediate signed loan notifications.
- Recovers committed but unreceipted notification events every ten minutes.
- Runs daily overdue reminders with `daily` or `once` policy filtering.
- Writes mock notification/reminder logs and deterministic receipts.
- Retries configured HTTP failures and reports failures to the shared error workflow.

## 3. Read and authorization model

| Read/action | Enforcement |
|---|---|
| Ordered public shelf | `list_public_listings` RPC returns exactly six fields for available, non-deleted rows, newest first |
| Private listing columns | Denied to `anon` and `authenticated` by explicit column grants; `select=*` fails |
| Current profile | `get_my_profile` returns own fields or null for anonymous/missing profiles |
| Own listings | `list_my_listings` derives owner from `auth.uid()` |
| Borrowing/incoming views | Participant-scoped RPCs return only the caller's loans |
| Admin lists and settings | Admin RPCs call the non-recursive `is_admin()` helper |
| Loan/admin writes | Transactional security-definer RPCs with explicit authorization and minimum execute grants |
| Automation reads/writes | Service-role-only RPCs behind HMAC-verified Next.js handlers |

RLS is enabled on every exposed base table. Ordinary roles receive no direct table INSERT/UPDATE/DELETE grants, so the state machine cannot be bypassed through PostgREST writes.

Security-definer functions use a fixed empty `search_path`, fully qualified objects, and explicit `auth.uid()`/role checks. Public execute is revoked before minimal grants are applied.

## 4. Loan state and transactional invariants

```text
requested → approved | rejected | cancelled
approved  → returnRequested | returned | cancelled
returnRequested → returned | cancelled
returned / rejected / cancelled are terminal
```

- Pending requests can be cancelled by the borrower and decided by the listing owner.
- Either participant can cancel an approved or return-requested loan.
- The borrower requests a return; the lender confirms it or marks an offline return directly.
- Date-only values use UTC semantics, a one-year start ceiling, and a 90-day span ceiling.
- A partial unique index prevents duplicate active requests per borrower/listing, including concurrent calls.
- Approval locks the loan and listing, rechecks availability, and permits only one allocation.
- True overlapping pending requests are auto-rejected; handoff dates are allowed.
- Every mutation writes its audit event in the same transaction.
- Return/cancellation restores availability only when the listing is live and no other approved loan occupies it.
- Soft deletion hides discovery and new requests while retaining loans and audit history.
- Every notification, including each auto-rejection, is returned by the committed RPC and dispatched independently by the server.

## 5. Notification durability

`loan_events` is the durable event source. `automation_receipts` provides deterministic idempotency keys:

- `notify:{eventId}`
- `overdue:{loanId}:{utcDate}`

The immediate path dispatches after the business transaction commits. Failure does not roll back the loan or pretend that notification delivery succeeded. Events older than ten minutes without a notification receipt enter the pending recovery query.

The receipt unique key is the final business dedupe guard. No exactly-once mock-log claim is made for an untested concurrent immediate/recovery race.

## 6. Overdue semantics

Overdue is computed from:

```text
status in (approved, returnRequested) AND endDate < current UTC date
```

It is not a stored status. The digest returns one global policy snapshot and eligible loans:

- `daily`: at most one reminder per UTC date while overdue;
- `once`: at most one reminder for the whole overdue period.

`last_reminder_at` supports filtering, while the deterministic receipt is the final idempotency guard.

## 7. Secrets and service-role boundary

- Browser code receives only the publishable/anon key and the user's Auth session.
- Ordinary reads and business mutations use the user-scoped client.
- The service-role key is confined to the single automation service-client factory and the local admin bootstrap script.
- Automation handlers verify HMAC and validate input before creating the service client.
- HMAC covers `${timestamp}.${rawBody}` with a 300-second acceptance window and timing-safe comparison.
- Secrets never enter source, workflow exports, screenshots, committed logs, or `NEXT_PUBLIC_` variables.

## 8. Verification layers

1. Deterministic application, mapping, session, and UI contracts plus mutation-red probes.
2. Real PostgreSQL tests with synthetic GoTrue users and real JWTs for RLS/RPC, concurrency, direct-write denial, and defect probes.
3. Real anonymous, two-user A/B, admin, responsive, and n8n workflow verification.

See `docs/verification.md` and the dated evidence packs for actual results and remaining boundaries.
