# Automation slice on Supabase/PostgreSQL — interface and integration notes

> Status: implemented on the `supabase-automation` branch (automation/notification slice of
> the Supabase port). This document defines interfaces and open integration items; it records
> no live verification results. Behavioral contract: `docs/features/supabase-notification-contract.md`.

## 1. What this slice provides

- `src/lib/automation/` — HMAC signing/verification, canonical notification payload,
  n8n dispatch helper, the repository's single service-role client factory, and shared
  route plumbing.
- `src/app/api/automation/` — HMAC-verified route handlers replacing the Convex HTTP actions.
- `automation/workflows/*.json` — the three n8n workflows retargeted from Convex to the
  Next.js endpoints, plus the new pending-notification recovery sweep.
- `docker-compose.yml` — n8n service pointing at the Next.js server through
  `host.docker.internal` (no tunnel, loopback only).

Deliberately unchanged here: `package.json` / lockfile (no new dependency — the service
client uses plain `fetch` against the PostgREST RPC surface), `.env.example`,
`supabase/migrations/` (database slice), and all existing UI/business components
(frontend slice).

## 2. Environment variables

| Variable | Side | Purpose |
| --- | --- | --- |
| `LENDLOOP_AUTOMATION_HMAC_SECRET` | Next.js **and** n8n | Shared HMAC-SHA256 secret. Missing on the Next.js side: every automation endpoint fails loudly with 500 `automation-secret-missing`. |
| `N8N_WEBHOOK_BASE_URL` | Next.js | e.g. `http://127.0.0.1:5678`. Base for the immediate notification dispatch. |
| `SUPABASE_URL` | Next.js (server) | Local Supabase REST base, e.g. `http://127.0.0.1:54321`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Next.js (server) | Service-role key. Only read inside `createAutomationServiceClient`, which is only called after HMAC verification in `/api/automation/*`. Never a `NEXT_PUBLIC_` variable. |
| `LENDLOOP_APP_BASE_URL` | n8n container | Base URL n8n uses to call Next.js. Defaults to `http://host.docker.internal:3000` in `docker-compose.yml`. |

## 3. Endpoints (all HMAC-verified before any service-role use)

Signature scheme is unchanged: `X-LendLoop-Timestamp` (Unix seconds) +
`X-LendLoop-Signature` = hex HMAC-SHA256 of `${timestamp}.${rawBody}`; 300 s skew limit;
constant-time compare; GETs sign the empty body. Uniform semantics:

- `401 { "error": "missing-timestamp" | "stale-timestamp" | "invalid-signature" }` — no writes, no service client created.
- `400 { "error": "malformed-body" | "missing-event-id" | "invalid-limit" | "unknown-loan" }` — deterministic caller errors; n8n must not retry these.
- `500 { "error": "automation-secret-missing" | "automation-backend-misconfigured" | "automation-rpc-failed" | "automation-internal-error" }` — loud configuration/backend failures.

| Endpoint | Body / query | Success 200 |
| --- | --- | --- |
| `GET /api/automation/overdue` | — | `{ mode, now, overdue: [...] }` from `overdue_digest`, mapped to the application wire shape |
| `POST /api/automation/reminder-receipt` | `{ loanId: uuid, utcDate: "YYYY-MM-DD", result?: string }` | `{ ok, key, inserted, receiptId }` |
| `GET /api/automation/notification-receipt?eventId=...` | — | `{ exists: boolean }` |
| `POST /api/automation/notification-receipt` | `{ eventId: string, loanId: uuid, result?: string }` | `{ ok, key, inserted, receiptId }` |
| `GET /api/automation/pending-notifications?limit=N` | `limit` optional, 1–200, default 50 | `{ notifications: LoanNotificationPayload[] }` |

`pending-notifications` hard-codes the ten-minute exclusion window server-side
(`PENDING_MIN_AGE_MS = 600_000`); callers cannot shrink it.

## 4. Database RPC contract (integration interface for the database slice)

The service client calls these PostgREST RPCs (`POST {SUPABASE_URL}/rest/v1/rpc/<name>`,
snake_case arguments). All must be service-role-only (no anon/authenticated grants) and
enforce their own validation:

| Function | Arguments | Returns |
| --- | --- | --- |
| `overdue_digest` | `{}` | Database: `{ mode, now: ISO timestamp, overdue: [{ loan_id, listing_name, borrower_display_name, lender_display_name, end_date, last_reminder_at }] }`; the service client maps this to `{ mode, now: number, overdue: [{ loanId, listingName, borrowerDisplayName, lenderDisplayName, endDate, lastReminderAt? }] }` |
| `record_overdue_reminder_receipt` | `{ p_loan_id, p_utc_date, p_result }` | Database: `{ key, inserted, receipt_id }`; the service client maps `receipt_id` to `receiptId`. Idempotent on `overdue:{loanId}:{utcDate}`; patches `loans.last_reminder_at` only on insert |
| `notification_receipt_exists` | `{ p_event_id }` | `{ exists: boolean }` for key `notify:{eventId}` |
| `record_notification_receipt` | `{ p_event_id, p_loan_id, p_result }` | Database: `{ key, inserted, receipt_id }`; mapped to `{ key, inserted, receiptId }`. Idempotent on `notify:{eventId}` |
| `pending_notification_events` | `{ p_limit, p_min_age: "600000 milliseconds" }` | Top-level array of database notification payloads, oldest first. The service client maps each `event_id/loan_id/listing_name/recipient_display_name` to the canonical camelCase wire fields and validates the result |

Error mapping on the Next.js side: an RPC error whose message contains `Loan not found`
maps to `UnknownLoanError` → HTTP 400. Any other failure → HTTP 500. Malformed rows in
`pending_notification_events` raise `AutomationRpcError` (loud) rather than being dropped.

## 5. Notification dispatch (integration interface for the frontend slice)

After a loan RPC commits, the Next.js server mutation entry point calls:

```ts
import { tryDispatchLoanNotification } from "@/lib/automation/dispatch";
import { notificationsFromLoanMutation } from "@/lib/automation/notificationPayload";

// The committed RPC returns a primary notification and, for approval, any
// auto-rejection notifications. Every one is mapped and dispatched.
const notifications = notificationsFromLoanMutation(rpcResult);
for (const notification of notifications) {
  const dispatch = await tryDispatchLoanNotification(notification);
  // dispatch.ok === false means the event is committed but not yet delivered;
  // it stays recoverable through the pending-notifications sweep.
}
```

- `canonicalNotificationBody` fixes the wire shape and key order; the golden vector
  (payload + expected JSON + expected HMAC hex) is pinned in
  `tests/automation/notificationPayload.test.ts` and `tests/automation/hmac.test.ts`.
- Dispatch uses a 15 s `AbortSignal.timeout`. `dispatchLoanNotification` throws
  (`NotificationDispatchError`); `tryDispatchLoanNotification` logs `console.error` and
  returns `{ ok: false, ... }` — failure never rolls back the business transaction.
- There is deliberately **no** endpoint that accepts a notification payload from the
  browser; payloads only ever come from committed RPC results (immediate path) or from
  `loan_events` via the service-role recovery query (sweep path).

## 6. n8n workflow changes

- All HTTP nodes now target `$env.LENDLOOP_APP_BASE_URL + "/api/automation/..."`
  (was `CONVEX_SITE_URL + "/automation/..."`).
- `docker-compose.yml`: `LENDLOOP_APP_BASE_URL` env (default
  `http://host.docker.internal:3000`) replaces `CONVEX_SITE_URL`; `extra_hosts` entry
  added for Linux Docker engines. Port binding stays `127.0.0.1:5678`.
- `request-notifications.json` gained a recovery branch: `Pending sweep 10min` schedule
  trigger → signed `GET /api/automation/pending-notifications?limit=50` → split → same
  receipt-lookup / dedupe / mock-log / receipt path as the webhook branch. A
  `Webhook caller?` gate ensures the `Respond 200` node only runs for webhook-triggered
  executions (a `respondToWebhook` node would fail in scheduled runs).
- Idempotency is unchanged: receipt existence precheck suppresses duplicate mock-log
  writes; `notify:{eventId}` / `overdue:{loanId}:{utcDate}` unique receipt keys are the
  final business dedupe guard. No exactly-once claim is made for concurrent immediate +
  sweep delivery of the mock log.
- `overdue-reminders.json` policy filter (daily/once via `lastReminderAt`) and bounded
  retries (3 tries, 2 s backoff) are unchanged; `error-handler.json` is unchanged.

## 7. Verified here vs. pending integration

Ran and passing on this branch (2026-12-10):

- `npx vitest run tests/automation` — 36/36 (golden HMAC vector, canonical payload,
  dispatch behavior, service-client request shape and error mapping, request
  verification semantics, all five route exports incl. 401-before-client ordering).
- `npm test` — 119/119 (includes the pre-existing Convex contract suite).
- `npm run lint` — clean.

Pending integration (blocked on the database/frontend slices, **not** verified here):

- `npm run typecheck` — this slice adds no errors; `demo/vite.config.ts` fails with a
  missing `@vitejs/plugin-react` type resolution that already exists at the base commit
  `7442374` (reproduced in the `lendloop-supabase` worktree). Owner: repo-wide cleanup.
- Live chain: real `supabase start` + the five RPCs from the database slice, real n8n
  run of all three workflows, dispatch-outage recovery, replay/wrong-signature/stale
  rejections against the live endpoints, forced receipt failure with retry count and
  error-workflow record. To be verified by the follow-up zero-context review session.
- `.env.example` entries for the variables in §2 (owned by the database/frontend slices).
