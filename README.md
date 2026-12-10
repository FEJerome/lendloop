# LendLoop

> Borrow what you need. Lend what you don’t.

LendLoop is a neighborhood tool-lending application built as a full-stack take-home assignment. The `supabase-postgres` branch contains the Supabase/PostgreSQL implementation. The original Clerk/Convex delivery remains on `main`.

## Stack

- Next.js App Router and TypeScript
- Supabase Auth with cookie-based browser/server sessions
- PostgreSQL with versioned SQL migrations
- Row-level security, explicit grants, and transactional RPC functions
- Self-hosted n8n for request notifications, recovery, overdue reminders, and error handling
- HMAC-signed automation requests and mock notification logs

## Documentation

- [Requirements and scope](docs/requirements.md)
- [Architecture, authorization, and state](docs/architecture.md)
- [Supabase/PostgreSQL implementation contract](docs/features/supabase-postgres-port.md)
- [Notification and automation contract](docs/features/supabase-notification-contract.md)
- [Database maintainer guide](docs/supabase-database.md)
- [Automation integration guide](docs/automation-supabase.md)
- [Verification record](docs/verification.md)
- [Production notes and known gaps](docs/production-notes.md)
- [Contributing and verification commands](CONTRIBUTING.md)
- [AI usage and human review](AI-USAGE.md)

## Local setup

### Prerequisites

- Node.js 24 or later and npm
- Docker Desktop
- Supabase CLI 3.5 or later (the commands below use `npx supabase@latest`)
- Chrome for the real-browser suites

### Install and start Supabase

```bash
npm install
npm install --prefix demo   # required before root typecheck includes demo/vite.config.ts
npx supabase@latest start
npx supabase@latest db reset
```

Create `.env.local` from `.env.example` and fill it with **local** values from:

```bash
npx supabase@latest status -o json
```

The browser receives only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. `SUPABASE_SERVICE_ROLE_KEY` is server-only and is used by HMAC-verified automation handlers and the local admin bootstrap script. Never commit `.env.local` or hosted secrets.

To synchronize the local admin allowlist, set comma-separated auth user UUIDs in `ADMIN_SUPABASE_USER_IDS` and run:

```bash
npm run bootstrap:admin
```

The script synchronizes promotion and demotion when invoked; it does not run on every request.

### Start the application

```bash
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Open `http://127.0.0.1:3000`. Local development uses synthetic email/password users only.

### Start n8n

```bash
docker compose --env-file .env.local up -d
```

Open `http://127.0.0.1:5678`, create a local synthetic owner, and import the three JSON files from `automation/workflows/`:

1. Request notifications
2. Overdue reminders
3. Error handler

Set the two business workflows' **Settings → Error workflow** to the imported error handler. Activate request notifications and overdue reminders. The error-only workflow remains linked but does not need independent activation.

Next.js calls n8n over the host loopback address; n8n calls Next.js through `host.docker.internal`. No public tunnel is required.

## Verification

Deterministic application and frontend checks:

```bash
npm test
npm run test:mutations
npm run lint
npm run typecheck
npm run build
npm audit
```

Stop the development server before running `npm run build`; do not let a production build and an active development server share the same `.next` directory.

Real local PostgreSQL checks require the Supabase stack and configured `.env.local`:

```bash
npm run test:db
npm run test:db:mutation
npm run test:db   # confirm probe restoration
```

Live anonymous and browser checks:

```bash
npm run verify:live:anonymous
npm run verify:browser
npm run verify:loans
```

The browser suites use synthetic users and isolated Chrome CDP endpoints. They never clear real sessions or broadly delete historical data. See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/verification.md](docs/verification.md) for prerequisites, evidence, current results, and live n8n coverage.

## Security shape

- Public listing reads return exactly six approved fields through an ordered RPC; private owner and timestamp columns are not publicly granted.
- Every exposed table has RLS and explicit grants. Ordinary direct table writes are denied.
- Loan and admin mutations run through transactional RPCs that recheck the caller, role, ownership, current state, and resource invariants.
- Approval locks the loan and listing, prevents double allocation, resolves real conflicts, and writes audit events atomically.
- Notification-producing mutations return every committed event, including automatic rejections. Dispatch failure leaves a recoverable event; `notify:{eventId}` receipts deduplicate immediate and recovery delivery.
- The service-role key never enters the browser or ordinary user mutation paths.

## Delivery boundaries

This repository is a locally verifiable full-stack implementation, not a claim of real production users, production incident history, hosted Supabase operations, or GDPR/HIPAA compliance. See [production notes](docs/production-notes.md) for the remaining production work.
