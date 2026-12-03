# Production notes and known gaps

> Scope: honest distance between this take-home implementation and a production service. Nothing here is claimed to be implemented. Sources: `docs/requirements.md` §8–§9 and recorded verification findings.

## Environment and secrets

- All secrets live in `.env.local` / `.env.convex.local` / n8n credentials; none are committed. Production would add a managed secret store, rotation schedule, and separate development/production Clerk and Convex instances.
- The `ADMIN_CLERK_USER_IDS` allowlist is server-side configuration. Production would want an audited bootstrap and offboarding procedure; there is deliberately no self-elevation path in the product.

## Known limitations recorded during verification

- **Slow networks (F7)**: on very slow or stalled connections the app can show prolonged loading states; there is no global timeout/offline UX. Recorded as a production gap, not a defect of the current slice.
- **Clerk development-instance redirects (F3)**: the Clerk development handshake can bounce a user to `localhost` instead of `127.0.0.1` (or vice versa) when the app is opened on a different host than the session was established on. Use one consistent origin; production instances use a fixed custom domain.
- **Real notification providers**: notifications are mock logs by design (assignment non-goal). Production would integrate an email/push provider behind the same signed automation boundary.

## Reliability and operations (not implemented)

- Database backups and restore drills (Convex exports or a managed backup plan).
- Centralized log aggregation, error tracking, and alerting; currently failures are visible in workflow error paths and local logs only.
- Rate limiting and abuse controls on public endpoints and mutations.
- Monitoring of the n8n tunnel and scheduled workflows (uptime checks, missed-run alarms).

## Security review backlog (not implemented)

- A full OWASP review pass, CSRF posture review for the automation HTTP endpoints beyond HMAC, and dependency-update cadence beyond the current `npm audit` gate.
- Secret rotation runbook for the HMAC shared secrets and deploy keys.

## Compliance

No HIPAA/GDPR or other compliance claim is made. This is a neighborhood tool-lending demonstration, not a medical or regulated production system.

## Scaling notes

- Reminder computation is query-time over the loans table; fine at assignment scale, would need indexing/pagination review with large histories.
- Single global reminder policy is an accepted product decision; per-item policies are an explicit non-goal.
