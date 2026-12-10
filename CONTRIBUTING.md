# Contributing to LendLoop

Thanks for helping keep the Supabase/PostgreSQL implementation reproducible and reviewable.

## Prerequisites

- Node.js 24+ and npm
- Docker Desktop
- Supabase CLI 3.5+ (via `npx supabase@latest`)
- Chrome for real-browser verification

## Setup

```bash
npm install
npm install --prefix demo
npx supabase@latest start
npx supabase@latest db reset
cp .env.example .env.local
npx supabase@latest status -o json   # fill only local values into .env.local
npm run bootstrap:admin              # when ADMIN_SUPABASE_USER_IDS is configured
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Never commit `.env*`, tokens, session data, browser profiles, or local database exports. `git check-ignore` should cover local secrets; if in doubt, do not add the file.

For n8n, run `docker compose --env-file .env.local up -d`, import the three workflow JSON files through the local UI, link the error workflow, and activate the two business workflows. No public tunnel is needed locally.

## Verification commands

Run the relevant checks before proposing a change. Numbers in `docs/verification.md` must come from actual output, never from plans.

```bash
npm test                      # deterministic application/frontend contracts
npm run test:mutations        # frontend defect probes; every probe must fail its target test
npm run lint
npm run typecheck             # demo dependencies must also be installed
npm run build                 # stop dev first; never share .next with a running dev server
npm audit
```

Real local PostgreSQL/Supabase:

```bash
npm run test:db               # real GoTrue users/JWTs, RLS, RPC, concurrency, application adapter
npm run test:db:mutation      # database defect probes; mutates and restores only the local test stack
npm run test:db               # prove probe restoration
```

Live browser checks:

```bash
npm run verify:live:anonymous # public field whitelist + anonymous/protected-call negatives
npm run verify:browser        # anonymous and signed-in baseline, desktop/mobile
npm run verify:loans          # real two-user request, decisions, returns, navigation, and responsive checks
```

Browser suites use isolated synthetic users/contexts. Never clear real cookies or sessions, never close persistent browsers, and never delete fixtures or historical loans broadly. New destructive probes must be limited to the operator's own synthetic objects and use normal business transitions for cleanup whenever possible.

## Change discipline

- **RLS/RPC authorization is mandatory.** Hiding a control is never an authorization check. New protected behavior needs anonymous, cross-user, and privilege-escalation negatives as applicable.
- Keep public listing responses at exactly the six approved fields. Do not grant `owner_id`, `deleted_at`, or `created_at` merely to make client rendering easier; use a controlled RPC for ordering.
- Ordinary business requests use user-scoped clients. Never import the automation service-role factory into a browser or ordinary user mutation path.
- Every security-definer function needs a fixed `search_path`, fully qualified objects, explicit caller/role checks, and minimum execute grants.
- Loan transitions, listing allocation, conflicting decisions, and audit events must remain atomic. Approval must preserve row locking and double-allocation prevention.
- Every committed notification, including approval auto-rejections, must be dispatched independently. Dispatch failure must leave a recoverable event rather than a false delivery claim.
- New behavior needs deterministic contracts first, then real database/browser evidence. A happy path never replaces negative-path tests.
- Failed or skipped checks stay visible in evidence until rerun; do not delete failing results to make a run look green.
- Update documentation numbers only from real command output with evidence paths.
- `src/middleware.ts` is session plumbing, not authorization. Change it only with an explicit contract and regression checks.

## Commits and review

- Keep commits scoped and explain behavior plus actual verification in the message.
- Database, authorization, multi-file application, and automation changes require implementation self-check followed by independent re-review.
- Visible UI changes also require an owner visual walkthrough before final presentation.
- Pushing branches, hosted deployment, making the implementation public, and using it in a formal job application are separate owner approvals.
