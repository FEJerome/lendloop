# Automation contract (n8n) — implementation draft, 2026-12-03

> Status: drafted by the orchestrator for the n8n implementation session under the standing autonomous-implementation authorization. Semantic decisions are logged here for the final review.
> Sources: `docs/requirements.md` §6, `docs/architecture.md` §5, `convex/schema.ts` (`appSettings`, `automationReceipts`, `loans.lastReminderAt`).

## Scope

Two self-hosted n8n workflows (local Docker) plus the Convex-side signed HTTP endpoint and notification dispatch:

1. **Request notifications**: Convex loan mutations → signed webhook → n8n → mock notification log.
2. **Overdue reminders**: n8n daily schedule → signed read of policy + overdue loans → mock reminders → idempotent signed write-back.

Out of scope: real email/push providers, per-item policies, custom cron UI, production tunnel hosting.

## Components

### docker-compose

- `docker-compose.yml` at the repository root: single `n8n` service (pinned image version), persistent volume for n8n data, timezone `UTC`, env-only secrets, no published ports beyond `5678` on localhost.
- Setup documented in README; workflow JSON import via the n8n UI or CLI.

### Shared secret and signing

- One HMAC secret `LENDLOOP_AUTOMATION_HMAC_SECRET` in `.env.local` (n8n/Next side) **and** in the Convex deployment via `npx convex env set` (`.env.local` never reaches Convex functions); same for `N8N_WEBHOOK_BASE_URL`.
- Signature scheme: `X-LendLoop-Timestamp` (Unix seconds) + `X-LendLoop-Signature` = hex HMAC-SHA256 of `${timestamp}.${rawBody}`.
- Verification on both directions; reject on timestamp skew > 5 minutes (replay resistance) and on any signature mismatch. Rejections are logged and visible.

### Workflow 1: request notifications

- Convex action (scheduled from the loan mutations) POSTs `{ eventId, loanId, type, listingName, recipientDisplayName, message }` to the n8n webhook (`N8N_WEBHOOK_BASE_URL` + path).
- `eventId` is deterministic per business event (loan event id), so a retry never duplicates effects.
- n8n verifies the signature, then writes to a mock notification log and POSTs a receipt back to Convex (`request_notification` receipt, key = `notify:{eventId}`). The receipt insert is idempotent: an existing key is a no-op success.
- Delivery failure (n8n down, bad signature) must surface: Convex action throws/logs, and the receipt absence is detectable. No silent swallow.

### Workflow 2: overdue reminders

- Schedule trigger: daily (UTC).
- n8n calls the Convex HTTP endpoint `GET /automation/overdue` with signed headers. Response: `{ mode: "daily" | "once", now, overdue: [{ loanId, listingName, borrowerDisplayName, lenderDisplayName, endDate, lastReminderAt }] }`.
  - Overdue = status `approved` OR `returnRequested`, `endDate` < today (UTC). `returnRequested` is still borrowed.
  - The endpoint reads the settings singleton; missing row = `daily` (no seed required).
- n8n filters per policy:
  - `daily`: skip if a receipt `overdue:{loanId}:{utcDate}` already exists for today.
  - `once`: skip if any `overdue:{loanId}:*` receipt exists for the current overdue period; the loan's `lastReminderAt` + receipts are the source of truth.
- For each reminder: mock log write + signed POST to `POST /automation/reminder-receipt` with key `overdue:{loanId}:{utcDate}`; the Convex mutation inserts the receipt idempotently and patches `loans.lastReminderAt`.
- Retries: n8n node retry on failure (bounded, e.g. 3 attempts with backoff); a dedicated **error workflow** receives failures and writes a visible error log entry. No infinite retry.

### Mock notification log

- Repository-local, gitignored log file (e.g. n8n writes to a mounted `automation-log/` volume) or n8n execution records; the verification suite reads it to assert notification content. Never contains secrets.

### Exported workflows

- `automation/workflows/*.json` exported without credentials (n8n export excludes credential secrets by design; review each export before committing). Secrets referenced only via credential names/env placeholders.

## Verification plan

- **Deterministic (convex-test)**: overdue query filtering (approved + returnRequested, endDate boundary, deleted listings still reported), policy filtering daily vs once, idempotent receipt insert (duplicate key = no-op), `lastReminderAt` patch, signature verification helper (valid/invalid/stale timestamp).
- **Mutation-red probes**: signature check removed → invalid signature accepted (test must fail); idempotency removed → duplicate receipt accepted (test must fail).
- **Live (requires running n8n + tunnel or local dispatch)**: full request-notification round trip; scheduled overdue run with daily and once modes; retry + error workflow triggered by a deliberately failing endpoint; replay of the same webhook produces no duplicate effects.

## Decision log (autonomous, for final review)

- One shared HMAC secret for both directions (simplest scheme that satisfies the bidirectional-signing requirement); distinct secrets per direction would be a production refinement.
- Receipt keys are deterministic (`notify:{eventId}`, `overdue:{loanId}:{date}`), so idempotency lives in the database, not in n8n memory.
- Overdue is computed at read time; no scheduled status mutation.
- `once` semantics: one reminder per overdue period (per loan), tracked via receipts, matching `docs/architecture.md` §5.

### Review addenda (2026-12-03, DeepSeek Flash independent review)

- The n8n policy filter keys on `lastReminderAt` (cheap common case), not on receipt existence; receipts remain the authoritative dedupe guard. On abnormal paths (e.g. a receipt written while the log write failed) the mock log may repeat a line while the business state stays idempotent — accepted, logged here rather than treated as a defect.
- Live-only assumptions to verify on the first real run: the readWriteFile node preserves `$json.receiptBody`/timestamp for the downstream receipt HTTP call, and the `automation-log` bind mount is writable by the n8n container.
- Unknown-loan receipt posts return 400 (not 500) so n8n retries are reserved for transient failures; the notification action's fetch has a 15s timeout.

### Live compatibility and replay addenda (2026-12-07)

- n8n 1.74.3 has no `readWriteFile` `append` operation: it silently produced an empty item stream, skipping the receipt and webhook-response nodes. Mock logging uses `operation: "write"` with `options.append: true`; the upstream Code node supplies the log line as base64 binary while preserving the JSON receipt fields. `respondToWebhook` reads the non-default HTTP status from `options.responseCode` (the 401 rejection is not a top-level `responseCode`).
- Notification replay dedupe is a signed `GET /automation/notification-receipt?eventId=...` existence precheck plus the existing idempotent receipt POST. First delivery retains log-then-receipt ordering; an existing `notify:{eventId}` key skips the duplicate mock-log append but still posts the receipt, which returns `inserted:false`. The precheck requires the same empty-body HMAC verification as other signed GETs and performs no writes.
