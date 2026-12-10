# Supabase Automation Static and Unit Verification — 2026-12-10

## Scope

- Branch: `supabase-postgres`
- Implementation commit: `d7527bf`
- Baseline: `7442374`
- Scope: HMAC helpers, canonical notification payloads, dispatch, service-role-only automation route handlers, n8n workflow exports, and local Docker Compose wiring.
- Explicitly out of scope: live PostgreSQL RPC integration and live n8n execution. Those checks remain pending until the database and application slices are integrated.

## Implementation self-check

- `npx vitest run tests/automation`: **36/36 PASS** across six files.
- `npm test`: **119/119 PASS** across twelve files.
- `npm run lint`: PASS.
- `npm run typecheck`: PASS after installing the demo package's already-declared dependencies with `npm install --prefix demo`.
- Workflow JSON static checks: node/connection validation passed; no hard-coded secrets and no remaining `CONVEX_*` references in the exported workflows.

## Independent re-review

A fresh zero-context K3 High reviewer independently inspected the diff and reran the commands. Verdict: **PASS, zero blocking findings**.

Reviewed behavior included:

- raw-body HMAC verification, a ±300-second timestamp window, hex shape checks, and timing-safe comparison;
- canonical field ordering and golden vectors shared with the n8n reconstruction;
- request verification before service-client creation;
- deterministic 400/401/500 mappings;
- the server-fixed ten-minute pending-notification window and bounded limit;
- dispatch timeout and recoverable failure semantics;
- reachable n8n connections, scheduled/webhook response separation, receipt deduplication, retries, and the unchanged error handler;
- no service-role browser exposure, committed secrets, or workflow references to the previous backend.

Independent results:

- automation tests: **36/36 PASS**;
- complete unit/contract suite: **119/119 PASS**;
- lint: PASS;
- typecheck: PASS after the documented demo dependency installation.

## Non-blocking observations carried into integration

1. The unknown-loan mapping currently recognizes the database error text `Loan not found`; verify this contract against the real PostgreSQL RPC during live integration.
2. The overdue workflow display name still contains `(daily)` although the policy is dynamic; cosmetic only.
3. The final environment template must include all new Supabase and automation variables.
4. Clean-clone setup must install the demo package's existing dependencies before running root typecheck, or the setup documentation must make that step explicit.

## Integration recheck after fast-forward merge

After the independently reviewed commit was fast-forwarded into `supabase-postgres`, the integration session reran:

- `npm test`: **119/119 PASS**;
- `npm run lint`: PASS;
- `npm run typecheck`: PASS.

## Remaining live verification

No claim is made yet for real Supabase RPC execution, real n8n workflow execution, replay/stale-signature rejection against live endpoints, dispatch-outage recovery, exact retry counts, or failure-fixture restoration. Those checks require the integrated database and application implementation.
