# Supabase n8n Live Verification — 2026-12-10

## Environment

- Local Next.js on `127.0.0.1:3000`.
- Local Supabase/PostgreSQL and real GoTrue users.
- Self-hosted n8n 1.74.3 bound to `127.0.0.1:5678`.
- No hosted deployment, public tunnel, real notification provider, or real user data.

The first n8n container creation hit a port conflict with the previous local instance. The residual container had no effective network or port mapping; it was force-recreated, after which `host.docker.internal:3000` returned HTTP 200. The failed executions remain in the local evidence rather than being presented as product successes.

## Immediate production notification chain

Through the actual Next.js UI, a synthetic borrower requested the standard Drill, the lender approved it, and the lender marked it returned. `automation-log/notifications.log` contains the corresponding `requested`, `approved`, and `returned` lines, and PostgreSQL contains exactly the three `notify:{eventId}` receipts with `result=logged`.

This exercised the production path: user session → server mutation → committed RPC payload → HMAC dispatch → n8n verification → mock log → idempotent receipt.

## Replay and signature negatives

Evidence: `test-results/n8n-live-2026-12-10/replay-and-signature-result.json`.

- Replaying the committed `requested` webhook returned 200 with `{"ok":true}`; the notification log stayed at three lines and no second business effect occurred.
- A wrong signature returned **401 `invalid-signature`**.
- A timestamp one hour old returned **401 `stale-timestamp`**.
- The final log count remained three.

## Overdue policies

A synthetic approved loan was moved into an overdue date window. The real overdue workflow produced one `reminders.log` entry and one `overdue:{loanId}:2026-12-10` receipt and set `last_reminder_at`.

- Same-day `daily` rerun: log count stayed at one.
- Switching to `once` and rerunning: log count stayed at one.
- The setting was restored to `daily`.

## Dispatch-outage recovery

Evidence fixture: `test-results/n8n-live-2026-12-10/pending-recovery-fixture.json`.

1. n8n was stopped.
2. A real UI request committed successfully; immediate dispatch could not succeed and was not claimed as delivered.
3. The committed event was aged beyond the ten-minute recovery threshold.
4. n8n was restarted. Unrelated historical synthetic events were receipted so they could not crowd out the bounded pending query.
5. The recovery sweep logged the event at `2026-12-10T06:40:30.444Z` and wrote exactly one `notify:{eventId}` receipt.

This verifies that a browser-independent committed event can be recovered after an outage.

## Retry and error workflow

Evidence: `test-results/n8n-live-2026-12-10/retry-500-attempts.log` and `automation-log/errors.log`.

A temporary, uncommitted local endpoint returned HTTP 500 only for the reminder-receipt node and logged every incoming attempt. Production-mode runs show two consecutive groups of exactly **three attempts**, each two seconds apart:

- `06:39:23.393`, `06:39:25.482`, `06:39:27.568`;
- `06:40:23.323`, `06:40:25.411`, `06:40:27.497`.

The linked Error Handler recorded the failed reminder node for those executions. n8n's serialized `runData` retains the final failed node attempt, so the endpoint's request log is the direct attempt-count evidence.

An earlier HTTP 404 injection produced a visible failure, but no per-request attempt log was retained, so this document does not claim whether that 404 was retried. The preserved HTTP 500 attempt log is the direct evidence for the configured three-attempt behavior.

## Restoration and cleanup

- The temporary 500 route was removed and was never committed.
- The valid local Supabase service configuration was restored from the ignored backup.
- The overdue workflow was restored to its correct receipt URL and daily 06:00 UTC schedule.
- Both retry fixtures subsequently produced real `overdue:...` receipts through the restored workflow; the UI reported `Workflow executed successfully`.
- Three overdue synthetic loans were returned and the pending-recovery request was cancelled through normal business transitions.
- The Error Handler remains linked as the error workflow but is not independently activated. Early activation attempts did produce the documented n8n warning; leaving it inactive avoids repeating that warning while preserving error-workflow invocation.

## Independent findings and remediation

The first independent live review confirmed the production chain but blocked on two issues:

1. **Mock-log duplication after receipt failure.** The aggregated append-only logs allowed a failed receipt write to produce multiple entries for one deterministic key. The workflows now write one deterministic file per notification event and per loan/UTC-day reminder. Recovery overwrites the same file instead of appending.
2. **Stale generated retry route.** The temporary fault route was removed from source, but `.next` still referenced it and the source directory remained empty. The generated `.next` directory and empty source directory were removed, followed by a successful typecheck.

The implementation log initially recorded two file measurements, but raw n8n history confirms **one failed execution** (execution 64). A separate independent execution (execution 69) forced another write of a different synthetic loan's own deterministic file by clearing only that loan's `last_reminder_at`. The evidence therefore uses one failed execution plus an independent idempotent rewrite, not two claimed failed executions and not a claim that execution 69 touched the execution-64 file:

- `deterministic-log-failure-result.json` (the two original file measurements)
- `deterministic-log-evidence-clarification.json` (execution-id reconciliation)
- `deterministic-log-restored-result.json`

Across the failed execution, independent rewrite, and restored execution, each deterministic reminder file had one line. The restored execution produced exactly one receipt. The fixture was returned through the normal state machine, the temporary route and empty directory were removed, and the generated `.next` directory was cleared again after the final fault-injection run. A subsequent dev restart and typecheck passed with zero retry-route artifacts. The static suite increased to **94/94** with **18/18** frontend defect probes and lint passing. `tests/automation/workflows.test.ts` pins the deterministic-file contract for both workflows.

## Independent-review boundary

These are implementation-session live results and remediation evidence. A final focused zero-context re-review must confirm the deterministic-log failure proof and the cleaned typecheck before this slice is called independently PASS.
