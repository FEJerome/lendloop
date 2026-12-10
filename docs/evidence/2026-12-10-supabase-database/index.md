# Supabase Database and Automation Adapter Verification — 2026-12-10

## Database implementation and independent review

- Database implementation: `071d410`, `ffca048`, `619a456` on `supabase-db-rls`.
- Integration merge: `e0b22b0`.
- Fresh zero-context K3 High database review verdict: **database slice PASS**.
- Reviewer independently ran `supabase db reset`, applying all eight migrations successfully, then:
  - original contract suite: **83/83 PASS**;
  - real PostgreSQL suite: **46/46 PASS**;
  - defect probes: **5/5 PASS**, including restoration;
  - post-restoration database suite: **46/46 PASS**;
  - lint and typecheck: PASS after installing the demo package's declared dependencies.

The tests use five synthetic GoTrue users and real JWTs through PostgREST/RPC. The concurrent approval probe produced one success and one availability rejection, not a logical double allocation.

Security review covered explicit grants, public column whitelists, anonymous/cross-user/admin negatives, direct-write denial, self-elevation prevention, security-definer `search_path` and caller checks, loan/listing locking, soft deletion, audit atomicity, deterministic receipts, and the pending-event age threshold.

## Integration blocker found and resolved

The database reviewer also exercised the automation service client's original calls against real PostgREST. All five failed with `PGRST202` because the application and database had different RPC names, argument names, and JSON shapes. The slices were explicitly **not integrated** at that point.

The application-side adapter was corrected in `be25fba`:

- `overdue_digest`;
- `record_overdue_reminder_receipt` with `p_loan_id`, `p_utc_date`, `p_result`;
- `notification_receipt_exists` with `p_event_id`;
- `record_notification_receipt` with `p_event_id`, `p_loan_id`, `p_result`;
- `pending_notification_events` with `p_limit` and an interval `p_min_age`.

The adapter now maps timestamp strings to epoch milliseconds, snake_case database rows to the application's camelCase wire format, `receipt_id` to `receiptId`, and the pending top-level array to canonical notification payloads.

`notificationsFromLoanMutation` maps the primary mutation notification and every nested approval auto-rejection. `recipient_profile_id` is deliberately excluded from the canonical n8n body.

## Independent adapter re-review

A second fresh zero-context K3 High review of `be25fba` returned **PASS**:

- unit/contract suite: **123/123 PASS**;
- automation suite: **40/40 PASS**;
- real database and application/database adapter suite: **49/49 PASS**;
- defect probes: **5/5 PASS**;
- post-restoration real suite: **49/49 PASS**;
- lint and typecheck: PASS;
- all five PostgREST calls succeeded without `PGRST202`.

The reviewer confirmed that the auto-rejection live test exercises a real new rejection event and cannot pass by reusing the original request notification.

## Repeated-run fixture hardening

The adapter review exposed a test-isolation issue rather than an application defect: old synthetic events without receipts could exceed the pending query limit after many runs. The reviewer restored determinism by receipting old synthetic events.

`15aec78` makes that isolation part of the disposable test setup: before each suite, old local test events receive deterministic notification receipts without deleting any loans, events, users, or audit history. The complete real database suite then passed **49/49 twice consecutively**.

## Remaining boundaries

- The frontend's production mutation entry points still must consume `notificationsFromLoanMutation` and dispatch every returned notification.
- The database and PostgREST adapter are verified, but the complete n8n webhook/workflow chain has not yet been verified.
- The once-per-overdue-period policy filter remains an n8n responsibility and requires live workflow verification.
- No hosted deployment, real production users, production incident history, or compliance status is claimed.
