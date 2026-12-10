# Production notes and known gaps

> Scope: the remaining distance between this locally verified Supabase/PostgreSQL implementation and a production service. Nothing in this document claims hosted deployment, real production users, or compliance certification.

## Environment and secrets

- Local secrets live in gitignored `.env.local` and n8n credentials. Production would require a managed secret store, separate development/production projects, rotation procedures, and restricted service-role access review.
- Admin promotion/demotion is a deliberate local bootstrap script. Production would need an audited bootstrap, offboarding, and periodic access-review process.
- Supabase Auth, PostgreSQL, and n8n currently run locally. No hosted Supabase project, production database migration, or public application deployment is claimed.

## Reliability and operations

- Migrations are reproducible from an empty local database. Production would still need online migration planning, backward-compatible rollout, backups, point-in-time recovery, and restore drills.
- Notification events and deterministic receipts provide recovery and idempotency. Production should add queue-depth/age metrics, delivery-latency alerts, and a monitored recovery worker rather than relying on manual inspection.
- n8n retries and the error workflow are verified locally. Production needs uptime checks, missed-schedule alarms, centralized logs, error tracking, and on-call ownership.
- The ten-minute recovery window reduces immediate/recovery races but does not prove exactly-once mock-log output under every concurrency scenario. Production should use a durable claim/lease protocol if strict exactly-once side effects are required.
- Realtime is only an invalidation signal; polling and visibility refresh are fallbacks. Production should monitor connection drops and backpressure.

## Security review backlog

- Add rate limiting and abuse controls to public reads, Auth endpoints, loan mutations, and automation handlers.
- Review CSRF posture, Content Security Policy, dependency-update cadence, and the complete OWASP ASVS surface.
- Automation GET requests sign the empty body, not query parameters. They are read-only locally, but production should consider signing the canonical query string for stronger replay integrity.
- Review every security-definer function after each migration, including `search_path`, execute grants, caller checks, row locking, and error-message leakage.
- Add a secret-rotation runbook for Auth signing keys, service-role keys, database credentials, and the HMAC shared secret.

## Product and presentation limitations

- Notifications are mock logs by design. Production would integrate an email/push provider behind the same authenticated automation boundary.
- Slow or offline networks can still produce loading delays; a global timeout/offline experience is not implemented.
- Admin query failures can be presented more explicitly, and mobile admin tables would benefit from a visible horizontal-scroll hint.
- Admin list endpoints are unpaginated at take-home scale; production needs pagination and query-plan review for large histories.
- Public ordering uses a controlled RPC because private timestamps are not publicly granted. Its performance should be reviewed with larger datasets.

## Data, privacy, and compliance

- All local fixtures are synthetic. No real patient, customer, or production user data is used.
- Public listing responses deliberately exclude owner identity and timestamps. Personal loans/events are participant-scoped, and admin access is separately enforced.
- Soft deletion preserves audit history; it is not a right-to-erasure workflow. A regulated product would need documented retention, deletion/export, access-review, and audit procedures.
- No HIPAA/GDPR or other compliance claim is made. Local RLS and audit evidence support a privacy-conscious design but do not establish legal or organizational compliance.

## Scaling and future work

- Review indexes and query plans for large loan histories, admin lists, pending-event recovery, and public catalog filtering.
- Add bounded pagination and backpressure to recovery batches, including a durable claim/lease model if multiple workers run concurrently.
- Add a partner-feed ingestion slice only as a separately reviewed increment; it is not part of the current verified core.
- Production deployment, hosted Supabase operations, real traffic, incident response, and performance tuning remain outside the evidence provided here.
