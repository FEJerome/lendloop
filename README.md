# LendLoop

> Borrow what you need. Lend what you don’t.

LendLoop is a neighborhood tool-lending application built as a full-stack take-home assignment. The repository is currently in its local implementation phase and is not yet public.

## Planned stack

- Next.js and TypeScript
- Clerk for authentication
- Convex for data, server functions, and authorization
- Self-hosted n8n for request notifications and overdue reminders
- HMAC-signed automation requests and mock notification logs

## Documentation

- [Requirements and scope](docs/requirements.md)
- [Loans task-level contract](docs/features/loans-contract-draft.md)
- [Planned architecture](docs/architecture.md)
- [Verification record](docs/verification.md)
- [Production notes and known gaps](docs/production-notes.md)
- [Contributing and verification commands](CONTRIBUTING.md)
- [AI usage and human review](AI-USAGE.md)
- [Chinese project field notes](docs/process/collaboration-history.zh.md) — internal working record; requires privacy and secret review before publication

## Setup

Requires Node.js 20.9 or later and npm.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

The current milestone includes Clerk sign-up/sign-in, Convex user profiles, live public listings, owner-scoped personal listings, category filters, a responsive authenticated listing form, and the loans workflow: requests, approval/rejection, cancellation, return, participant-scoped request views, listing allocation, audit events, and frontend/backend UTC date validation. Create `.env.local` from `.env.example` with your own development Clerk and Convex values, then run `npx convex dev` in another terminal before `npm run dev`. For non-interactive deploy-key workflows, keep credentials in a separate ignored `.env.convex.local` and use `npx convex dev --env-file .env.convex.local --tail-logs disable`.

The current implementation uses Next.js 15.5.29 and Clerk Core 3. Verify it with:

```bash
npm run lint
npm run typecheck
npm run build
```

## Verification

Run deterministic contract tests without external services:

```bash
npm test
npm run test:mutations
```

The mutation runner copies the relevant source into ignored `test-results/` directories and proves that each defect probe registered in `scripts/verify-mutations.mjs` makes its targeted contract fail with a defect-specific assertion signature. It does not modify the implementation under test.

Stop the development server before running `npm run build`; do not let a production build and an active development server share the same `.next` directory.

Additional live checks and their environment prerequisites are documented in [docs/verification.md](docs/verification.md):

```bash
npm run verify:live:anonymous
npm run verify:browser
npm run verify:loans
```

The live anonymous check requires development values in `.env.local`. Browser verification requires the running app and signed-in Chrome CDP endpoints; anonymous checks use an isolated incognito context and never clear the existing session. Public-safe evidence is indexed in [the identity/listing baseline evidence pack](docs/evidence/2026-11-25-verification-baseline/index.md) and [the loans evidence pack](docs/evidence/2026-11-25-loans/index.md).

## Delivery boundaries

The assignment itself does not specify a submission countdown. The internal 24-hour implementation budget is self-imposed and must not be presented as a requirement from the assignment or as a claim that all planning and delivery took only 24 hours.
