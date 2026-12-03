# Contributing to LendLoop

Thanks for your interest. This document explains how to set up, verify, and propose changes safely.

## Prerequisites

- Node.js 20.9+ and npm
- A free [Clerk](https://clerk.com) development instance and a free [Convex](https://convex.dev) dev deployment
- Chrome (for the real-browser verification suites)

## Setup

```bash
npm install
cp .env.example .env.local
# Fill in Clerk publishable/secret keys and the Convex URL (see README.md)
npx convex dev --once        # push functions to your dev deployment
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Never commit `.env*` files, tokens, session data, or browser profiles. `git check-ignore` should cover them; if in doubt, do not add the file.

## Verification commands

Run everything before proposing a change. Numbers in `docs/verification.md` always come from the latest actual run, never from plans.

```bash
npm test                      # deterministic Convex contract tests
npm run test:mutations        # mutation-red proofs: each probe must fail its target test
npm run lint
npm run typecheck
npm run build                 # stop the dev server first; never share .next with a running dev
npm audit
npm run verify:live:anonymous # anonymous public API + protected-call negatives (needs .env.local)
npm run verify:browser        # signed-in baseline (needs Chrome CDP on port 17359)
npm run verify:loans          # real two-user A/B flow (needs two signed-in Chrome CDP endpoints)
```

Browser rules for the live suites: never clear cookies/sessions, never close the persistent browsers, never delete fixtures or historical loans broadly, and keep the `Walkthrough A Hammer` manual records untouched. Fixture reset is limited to active loans on `Test Cordless Drill` and `Ab`.

## Change discipline

- **Function-level authorization is mandatory.** Hiding a control in the UI is never an authorization check; every protected Convex function needs a cross-user or privilege-escalation negative test.
- New behavior needs deterministic contracts first, then live evidence. A happy path never replaces negative-path tests.
- Failed or skipped checks stay visible in the evidence until rerun; do not delete failing `test-results` to make a run look green.
- Documentation numbers are updated only from real command output, with evidence paths (`test-results/...` and `docs/evidence/...`).
- `src/middleware.ts` carries the Clerk same-URL continuation contract; do not modify it without an explicit decision record.

## Commits and pull requests

- Keep commits scoped and explain the user-visible behavior and the verification evidence in the message.
- Publication (making the repository public), deployment, and any use of the project in a formal job application are separate approvals by the repository owner — do not perform them in a PR.
