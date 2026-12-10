# Supabase Notification and Automation Contract

> Status: approved implementation contract for the `supabase-postgres` branch. This document defines behavior, not verification results. Evidence must be added to `docs/verification.md` only after execution.

## 1. Mutation and dispatch path

Reads may use a browser or request-scoped Supabase client protected by RLS. Loan mutations use Next.js server entry points with the caller's user-scoped Supabase session:

```text
Browser -> Next.js mutation entry point
        -> user-scoped PostgreSQL RPC
        -> committed loan/listing/audit changes + notification payload
        -> immediate n8n dispatch
```

The server must not use a service-role key for the business RPC. PostgreSQL remains responsible for caller, ownership, role, state, and transaction checks.

Every notification-producing RPC returns the committed `event_id` and the canonical notification payload. The server does not accept an arbitrary notification payload from the browser and does not need to reread private recipient data through RLS.

Immediate dispatch happens after commit. Dispatch failure does not roll back the business transaction and does not create a false user-facing success claim about notification delivery. The committed event remains recoverable through the pending-notification path.

## 2. Canonical payload

The application maps database snake_case fields to this exact wire shape:

```json
{
  "eventId": "...",
  "loanId": "...",
  "type": "requested",
  "listingName": "...",
  "recipientDisplayName": "...",
  "message": "..."
}
```

Recipient selection is performed by the database mutation and returned to the application:

- `requested`, `returnRequested` -> lender;
- `approved`, `rejected`, `cancelled`, `returned` -> borrower.

HMAC input uses one canonical serialization function in the application and an exactly matching reconstruction in n8n. A golden test vector must cover field order and values. Directly forwarding an arbitrary RPC/JSON object is not accepted.

## 3. Durable recovery

`loan_events` is the durable notification event record. `automation_receipts` stores the deterministic `notify:{eventId}` key after processing.

The database exposes service-role-only automation functions for:

- the overdue policy and eligible-loan digest;
- recording reminder receipts;
- checking notification-receipt existence;
- recording notification receipts;
- listing pending notification payloads in ascending creation order.

Pending notifications have no corresponding notification receipt. The recovery query excludes very recent events (initially ten minutes) to reduce overlap with the immediate path, supports a bounded limit, and never weakens RLS for ordinary clients.

The receipt unique key is the final guard against duplicate business effects. Concurrent immediate/recovery delivery is not claimed to provide exactly-once mock-log output unless a real concurrency test proves it.

## 4. n8n workflows

### Request notifications

- Immediate signed webhook receives the canonical payload.
- Signature and timestamp verification precede all business effects.
- Receipt existence is checked before mock logging.
- New events are logged and receipted idempotently; replays do not repeat business effects.
- Each notification writes one deterministic mock file per event; each overdue reminder writes one deterministic file per loan and UTC date. Retries and recovery overwrite the same file instead of appending duplicate entries, including when receipt writing fails after the mock write.
- A scheduled recovery branch reads pending notifications and feeds the same receipt/log path.
- Bounded retries and the shared error workflow remain enabled.

### Overdue reminders

- Scheduled run reads one global policy snapshot and eligible loans through a signed endpoint.
- `approved` and `returnRequested` both count as still borrowed.
- `daily` permits at most one effect per UTC date; `once` permits one for the overdue period.
- Reminder receipts use `overdue:{loanId}:{utcDate}` and remain idempotent across retries and policy switches.

### Error handler

The existing visible error log behavior is retained. Failure-injection verification must restore the original endpoint and environment afterward.

## 5. Service-role and network boundary

- Browser code receives only the publishable/anon key and the user's Auth session.
- Ordinary application reads and business RPCs use the user-scoped client.
- The service-role key has one server-only client factory and is used only by HMAC-verified automation route handlers.
- Those route handlers authenticate and validate the request before creating the service client or calling a service-role-only RPC.
- The key never uses a `NEXT_PUBLIC_` variable and never appears in committed files, exports, screenshots, or logs.

Local execution needs no public tunnel:

- Next.js calls n8n through the host loopback address.
- n8n calls Next.js through `host.docker.internal`.
- n8n remains bound to `127.0.0.1`.
- Supabase remains the local Docker stack.

Any future hosted deployment or tunnel requires a separate security review and owner approval.

## 6. Required live checks

1. Request and approval produce the expected notification logs and receipts.
2. Replay produces no second business effect and no duplicate receipt.
3. Wrong signatures and stale timestamps are rejected without writes.
4. Daily and once reminder policies behave correctly, including same-day reruns and policy switching.
5. A dispatch outage leaves a committed event that the recovery branch later processes.
6. A forced receipt failure produces exactly the configured retry count and a visible error-workflow record.
7. Missing HMAC configuration fails loudly rather than bypassing verification.
8. Failure fixtures are restored and no synthetic cleanup touches real users or unrelated data.
