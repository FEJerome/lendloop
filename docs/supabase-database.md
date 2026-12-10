# LendLoop Supabase/PostgreSQL Database (maintainer guide)

This document is the maintainer-facing reference for the database slice of the
`supabase-postgres` implementation: schema, RLS, grants, RPCs, the auth
trigger, admin bootstrap, and the test suites. The product-level contract is
[features/supabase-postgres-port.md](features/supabase-postgres-port.md); the
behavioral reference remains `docs/requirements.md` plus the Convex sources.

## Prerequisites

- Docker Desktop running.
- Supabase CLI **3.5.0** (`supabase --version`). This project is initialized
  with `supabase/config.jsonc` (CLI 3.x format — there is no `config.toml`).
- Node.js 24+, `npm install`.

## Daily commands

```bash
supabase start            # start the local stack (project: lendloop-supabase-db)
supabase db reset         # drop + rebuild from supabase/migrations/*, then seed
supabase status -o json   # connection details (URL, anon key, service key, DB URL)
supabase stop             # stop the stack (does not touch other Docker projects)

npm test                  # Convex-contract unit tests (no database needed)
npm run test:db           # live PostgreSQL RLS/RPC tests (needs supabase start)
npm run test:db:mutation  # defect probes (needs supabase start; mutates + restores)
npm run bootstrap:admin   # sync profiles.role with ADMIN_SUPABASE_USER_IDS
```

`test:db` / `test:db:mutation` resolve connection details from the environment
variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_DB_URL` (e.g. exported from the gitignored `.env.local`), or fall
back to `supabase status -o json` when the CLI is on PATH. A clean-environment
run is:

```bash
supabase start
supabase db reset
npm install
npm test
npm run test:db
npm run test:db:mutation
```

## Configuration decisions

- `api.auto_expose_new_tables = false`: nothing in `public` is reachable
  through the Data API unless a migration grants it explicitly. Every table
  and function grant lives in versioned migrations; dashboard-only state is
  not accepted.
- All six tables have RLS enabled and no `FORCE RLS` (security-definer RPCs
  owned by postgres intentionally bypass RLS after doing their own explicit
  authorization checks).

## Schema mapping (Convex → PostgreSQL)

| Convex | PostgreSQL | Notes |
|---|---|---|
| `users` | `profiles` | `id` = `auth.users.id`; created by auth trigger |
| `listings` | `listings` | `ownerId`→`owner_id`, `deletedAt`→`deleted_at` |
| `loans` | `loans` | `startDate`/`endDate` are `date` (UTC date-only) |
| `loanEvents` | `loan_events` | `fromStatus` nullable |
| `appSettings` | `app_settings` | singleton enforced by PK `key = 'global'` |
| `automationReceipts` | `automation_receipts` | `key` unique |
| ms epoch numbers | `timestamptz` | JSON payloads carry ISO strings |
| `_id` strings | `uuid` PKs | — |

Table columns are snake_case. RPC JSON payloads are snake_case too; the
application layer maps them to the canonical camelCase wire fields
(interface freeze 2026-12-10).

Database-level invariants beyond the RPCs: `loans_no_self_borrow`
(`borrower_id <> lender_id`), `loans_valid_date_range`, category/condition/
status/workflow-type CHECK constraints, and the partial unique index
`loans_one_active_per_borrower` (one active loan per borrower per listing —
backstop behind the in-transaction check in `request_loan`).

## Identity and the auth trigger

`handle_new_user()` (trigger on `auth.users`) creates the `profiles` row
synchronously at sign-up with `role = 'user'`, `trusted_lender = false`, and a
display name from `raw_user_meta_data->>'display_name'` (falling back to the
email local part, then `'Neighbor'`). Signup metadata can never inject
`role`/`trusted_lender`. There is no `ensure_profile` RPC and no lazy-creation
window — the deliberate semantic difference from the Convex `users.ensure`
flow, recorded in the feature doc.

## Roles, grants, and RLS matrix

| Table | anon | authenticated | service_role |
|---|---|---|---|
| `listings` | SELECT 6 public cols, available+non-deleted rows | same as anon | full DML |
| `profiles` | — | SELECT own row (5 cols) | full DML |
| `loans` | — | SELECT participant/admin rows | full DML |
| `loan_events` | — | SELECT participant/admin rows | full DML |
| `app_settings` | — | SELECT admin-only | full DML |
| `automation_receipts` | — | SELECT admin-only | full DML |

- The public shelf is **column-grant + RLS, no view**: exactly
  `id, name, category, condition, description, status`. `owner_id`,
  `deleted_at`, `created_at` are denied at the permission layer; `select=*`
  fails. Clients must name the six columns explicitly.
- `list_public_listings(p_category)` is the ordered public-shelf RPC. It
  returns the same six fields, newest first, without granting `created_at` to
  callers. Use the direct six-column read only when ordering is unnecessary.
- No INSERT/UPDATE/DELETE is granted to `anon`/`authenticated` anywhere:
  all writes flow through the RPCs below, so the state machine cannot be
  bypassed by direct table writes.
- `is_admin()` is a stable security-definer function with
  `SET search_path = ''`; it is the single admin check used by RLS policies
  and admin RPCs (no recursion: `profiles` policies never reference the other
  tables).

## RPC inventory (exact signatures)

All functions are `security definer`, `set search_path = ''`, with fully
qualified objects; PUBLIC EXECUTE is revoked in
`*_function_grants.sql` and minimal grants applied. The caller is always
`auth.uid()`, never an argument. The `notification` object embedded in
mutation results has the shape:

```json
{
  "event_id": "uuid", "loan_id": "uuid", "type": "approved|...",
  "listing_name": "...", "recipient_profile_id": "uuid",
  "recipient_display_name": "...", "message": "..."
}
```

Recipient rule (frozen): `requested`/`returnRequested` → lender;
`approved`/`rejected`/`cancelled`/`returned` → borrower. The application layer
maps these to the canonical wire body `eventId / loanId / type / listingName /
recipientDisplayName / message`.

### Public catalog (EXECUTE → `anon`, `authenticated`)

- `list_public_listings(p_category text default null)` → an array containing
  exactly the six public listing fields, filtered to available, non-deleted
  rows and ordered `created_at DESC, id DESC`. The timestamp is used only for
  ordering inside the function and is never returned.

### User-facing (EXECUTE → `authenticated`; `get_my_profile` also `anon`)

- `request_loan(p_listing_id uuid, p_start_date date, p_end_date date)`
  → `{ loan_id, event_id, notification }`
- `approve_loan(p_loan_id uuid)`
  → `{ loan_id, event_id, notification, auto_rejected_count, auto_rejections: [{ loan_id, event_id, notification }] }`
- `reject_loan(p_loan_id uuid)` → `{ loan_id, event_id, notification }`
- `cancel_loan(p_loan_id uuid)`
  → `{ loan_id, event_id, notification, availability_restored }`
  (`availability_restored` is JSON null for pending-request cancels)
- `request_return(p_loan_id uuid)` → `{ loan_id, event_id, notification }`
- `mark_returned(p_loan_id uuid)` → `{ loan_id, event_id, notification, availability_restored }`
- `confirm_returned(p_loan_id uuid)` → `{ loan_id, event_id, notification, availability_restored }`
- `create_listing(p_name text, p_category text, p_condition text, p_description text)` → `{ listing_id }`
- `list_my_listings()` → array of full own listings (incl. `owner_id`, `deleted_at`)
- `list_my_borrowing()` / `list_incoming_requests()` → participant loan views
  (`id, listing_id, start_date, end_date, status, listing|null, counterparty_name`)
- `get_my_profile()` → `{ role, trusted_lender, display_name }` or null

Concurrency: `approve_loan` takes `FOR UPDATE` row locks on the loan and then
the listing; a concurrent second approval on the same listing re-reads the
listing after the lock wait and fails the availability re-check, so double
allocation is impossible. The partial unique index is the backstop for
duplicate active requests.

### Admin (EXECUTE → `authenticated`, `is_admin()` enforced inside)

- `admin_list_loans()` / `admin_list_listings()` / `admin_list_users()`
- `admin_soft_delete_listing(p_listing_id uuid)` → `{ listing_id, already_deleted }` (idempotent)
- `admin_set_trusted_lender(p_user_id uuid, p_trusted boolean)` → `{ user_id, trusted_lender }`
- `admin_get_settings()` → `{ overdue_reminder_mode, updated_at? }` (defaults to `daily` with no row)
- `admin_set_overdue_reminder_mode(p_mode text)` → `{ overdue_reminder_mode, updated_at }`

### Automation (EXECUTE → `service_role` only)

- `overdue_digest()` → `{ mode, now, overdue: [{ loan_id, listing_name, borrower_display_name, lender_display_name, end_date, last_reminder_at }] }`
  (still-borrowed = `approved`/`returnRequested` with `end_date < today` UTC)
- `record_overdue_reminder_receipt(p_loan_id uuid, p_utc_date date, p_result text)`
  → `{ key, inserted, receipt_id }`; key `overdue:{loanId}:{utcDate}`, repeat = no-op
- `notification_receipt_exists(p_event_id uuid)` → `{ exists }`
- `record_notification_receipt(p_event_id uuid, p_loan_id uuid, p_result text)`
  → `{ key, inserted, receipt_id }`; key `notify:{eventId}`, replay = no-op
- `pending_notification_events(p_limit integer default 100, p_min_age interval default '10 minutes')`
  → array of canonical notification payloads for loan events without a
  `notify:{eventId}` receipt, oldest first; the default 10-minute minimum age
  lets the immediate dispatch path win races with the compensation poller
- `get_notification_event(p_event_id uuid)` → one canonical payload

There is deliberately no outbox table: `loan_events` is the source of truth
and `automation_receipts` the deterministic dedupe guard for both the
immediate and the compensation path.

## Admin bootstrap

`scripts/bootstrap-admin.mjs` (`npm run bootstrap:admin`) synchronizes
`profiles.role` with the comma-separated `ADMIN_SUPABASE_USER_IDS` allowlist:
listed users are promoted, current admins not listed are demoted. It runs with
the service-role key, only when invoked — it is **not** a per-request or
per-login sync. If an allowlisted user registers later, re-run the script.
Users can never promote themselves (no profile UPDATE grant; the trigger never
assigns roles). Real UUIDs/keys live only in the gitignored `.env.local`.

## Realtime

`public.loans` is added to the `supabase_realtime` publication as an
invalidation signal only (the frontend keeps a polling fallback). RLS is
unchanged: subscribers only receive change events for rows their own SELECT
policy admits.

## Tests

- `tests/db/` — live integration suite (50 tests): schema/constraints, public
  read surface and ordered shelf RPC, cross-user/anon/admin RLS, direct-write
  denial, full loan state machine, date ceilings, conflict/handoff
  auto-rejection, concurrent approval serialization, audit atomicity, admin
  actions, bootstrap script promote/demote, automation digest/receipts/pending
  events, and the live application automation adapter. Users are real GoTrue
  accounts created via the admin API; every user call carries a real
  GoTrue-issued JWT through PostgREST/RPC. Nothing is mocked.
- `tests/db-mutation/` — defect probes P1–P5: each opens one hole (RLS policy,
  RPC owner check, profile self-update grant, duplicate-active guards,
  automation grant), proves the suite catches it, then restores the captured
  original definition and proves the guard holds again.
