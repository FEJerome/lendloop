# Supabase Clean-Clone Reproduction — 2026-12-10

## Scope

- Source: local `file://` clone of `supabase-postgres` at `05eea04`.
- Target: a new empty directory with no previous `node_modules`, `.next`, test artifacts, or browser profile.
- Local `.env.local` was copied into the ignored target path for the shared local Supabase test stack; it was not committed and no hosted service was used.

## Commands and results

1. `npm install`: 410 packages installed successfully.
2. `npm install --prefix demo`: 85 packages installed successfully.
3. `npm test`: **94/94 PASS** across 14 files.
4. `npm run test:mutations`: **18/18 RED CONFIRMED** with the expected defect signatures.
5. `npm run lint`: PASS.
6. `npm run typecheck`: PASS.
7. `npm run build`: PASS on Next.js 15.5.29, including all application and automation routes.
8. `npm run test:db`: **50/50 PASS** against the real local Supabase stack with real GoTrue users/JWTs.
9. `npm run test:db:mutation`: **5/5 PASS**.
10. `npm run test:db` again after the probes: **50/50 PASS**, confirming restoration.

This demonstrates that the deterministic checks, production build, and live PostgreSQL suites do not depend on the original implementation worktree or its generated artifacts.

## Boundaries

- The shared local Supabase service was reused for the live database tests; the application source and Node dependencies came from the clean clone.
- Browser and n8n evidence is recorded in the frontend and live evidence packs rather than duplicated here.
- No hosted deployment, real production users, production operations history, or compliance status is claimed.
