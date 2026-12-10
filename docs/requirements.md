# LendLoop Requirements and Scope

> Current execution requirements. The pre-project contract in the owner's private planning workspace is a startup snapshot and is no longer the live source.
> JD source: https://remotive.com/remote-jobs/software-development/full-stack-developer-2091165
> JD time-limit recheck: 2026-11-23. No completion deadline, submission countdown, or recommended duration was stated. Recheck before formal submission.

## 1. Product goal

Build a working tool-lending application that demonstrates full-stack implementation, function-level authorization, reliable automation, and reproducible delivery within a self-imposed implementation budget.

Success means that all required behavior is implemented and verified. Bonus features and visual polish must not substitute for required behavior.

## 2. Required user experience

### Public

- Brand: **LendLoop**.
- Tagline: `Borrow what you need. Lend what you don’t.`
- Read-only listing of available tools with name and category.
- Public responses must not expose the listing owner.
- `Sign in to lend or borrow` connects to Supabase Auth.

### Authenticated users

- Create a listing with name, category, condition, and short description.
- Display availability separately from condition.
- Request another user's tool with a start and end date.
- Approve or reject requests for tools they own.
- Cancel a request while it is pending; either party may cancel an approved or return-requested loan before completion.
- As the borrower of an approved loan, request a return; the lender confirms receipt.
- As the lender, mark a loan returned directly when the item has already come back.
- Browse all tools and filter by category.
- Switch between `Browse tools` and `My workshop`; at 1024px and wider the two items form a left sidebar, below that they become top tabs. Anonymous visitors do not see `My workshop`.
- Use `My listings`, `My requests`, and `Incoming requests` views; request lists split into Active and collapsed History groups, five rows per page with Load more.
- See a real-time count of actionable incoming items (new requests and returns awaiting confirmation) in the `Incoming requests` tab badge and a workshop summary.

### Administrators

The admin page must support:

- Delete any listing using soft deletion.
- View all loans.
- Mark or unmark a lender as `Trusted Lender`.
- Configure the global overdue reminder policy: `daily` or `once`.

Admin authorization must be enforced by PostgreSQL RLS and transactional RPC functions, not only by hiding UI controls.

## 3. Confirmed implementation decisions

| Topic | Decision |
|---|---|
| Repository | `supabase-postgres` branch of the existing LendLoop repository; `main` preserves the original Clerk/Convex delivery |
| n8n | Local Docker self-hosting |
| Supabase Auth / PostgreSQL | Local Supabase CLI/Docker; hosted accounts and deployment require separate approval |
| Notifications | Mock log; no real email, Slack, or Discord integration in this scope |
| Return flow | Borrower requests a return from `approved`; the lender confirms receipt. The lender may still mark returned in one step for an offline return. |
| Deletion | Soft deletion through `deletedAt`; retain historical loans and audit records |
| Dates | Date-only values interpreted using UTC |
| Overdue | Derived from `status ∈ {approved, returnRequested} AND endDate < current UTC date`; not a stored status |
| Admin bootstrap | The controlled `ADMIN_SUPABASE_USER_IDS` bootstrap script synchronizes promotion/demotion when invoked; no client-side role elevation |
| Current profile query | `get_my_profile` returns null for anonymous callers and authenticated users without a profile; protected listing/loan functions still reject anonymous callers |
| Loans interface guidance | The loans interface contract must address stable sign-in initialization, visible validation guidance, and clear post-action next steps identified by the role walkthrough |
| Publication | Only after required behavior, verification, secret/privacy review, and user approval |
| Formal application | Separate final review and explicit approval |

## 4. Working data model

Field types, constraints, grants, and indexes are finalized in versioned PostgreSQL migrations without weakening these invariants.

### `profiles`

- `id` — UUID referencing `auth.users.id`
- `role` — `admin | user`
- `trustedLender` — boolean
- `displayName`
- `createdAt`

### `listings`

- `ownerId`
- `name`, `category`, `condition`, `description`
- `status` — `available | unavailable`
- `deletedAt?`
- `createdAt`

Availability is linked to loans:

- Approving a loan changes the listing to `unavailable` in the same transaction.
- Return confirmation, cancellation of an approved or return-requested loan, or a one-step lender return restores `available` only when the listing is not deleted and no other approved loan occupies it.
- Requesting a return keeps the listing `unavailable`; the tool is still out until the lender confirms or the loan is cancelled.
- Approval rechecks current availability; multiple pending requests must not result in double allocation.
- Deletion hides the listing from public discovery and new requests but does not erase loan history or silently cascade into audit records.

### `loans`

- `listingId`, `borrowerId`, `lenderId`
- `lenderId` is an immutable server-derived snapshot of the listing owner at request creation, indexed by `by_lender` for participant-scoped incoming queries
- `startDate`, `endDate` — date-only, UTC interpretation
- `status` — `requested | approved | returnRequested | rejected | cancelled | returned`
- `createdAt`, `decidedAt?`, `returnedAt?`
- `lastReminderAt?`

Rules:

- Users cannot request their own listing.
- A borrower may have only one active loan (`requested` / `approved` / `returnRequested`) per listing at a time; re-request is allowed after the previous loan reaches a terminal state. This is enforced by the PostgreSQL RPC and a partial unique index, not only in the UI.
- Multiple borrowers may hold pending requests for one listing. Approving one automatically rejects other pending requests with truly conflicting date windows (overlap), except handoffs where one loan's `endDate` equals another's `startDate`; two requests for the exact same single day always conflict. Non-conflicting requests stay queued, and no second approval can allocate an unavailable listing.
- The date range must be valid: real UTC dates, start not before today, end on or after start, start at most one year from today, and span at most 90 days (ceilings ruled by the user on 2026-12-03).
- Every transition validates current state, actor, and resource ownership.
- Admin visibility does not make an admin a loan participant; approval/rejection remains with the listing owner, return requests with the borrower, and return confirmation or one-step return with the lender.

### `loanEvents`

Stores who changed which loan, when, and from/to which state. Event insertion and the loan transition occur in the same PostgreSQL transaction.

### `appSettings`

Singleton global settings:

- `overdueReminderMode` — `daily | once`, default `daily`
- `updatedBy`, `updatedAt`

If no settings row exists, application behavior defaults to `daily`; no manual data initialization should be required. The policy is global, with no per-category, per-listing, per-loan, per-user, or custom-cron overrides.

### `automationReceipts`

- Unique idempotency key
- Workflow type
- Associated loan
- Processed timestamp and necessary result data

Overdue reminder writes use `overdue:{loanId}:{reminderDate}` as the deterministic key. Both reminder modes prevent duplicate same-day effects, including after a policy change.

## 5. Loan state machine

The accepted next-slice acceptance contract is [loans-contract-draft.md](features/loans-contract-draft.md). Implementation self-check is complete; independent review and final user role/visual approval remain pending.

```text
requested → approved | rejected | cancelled
approved  → returnRequested | returned | cancelled
returnRequested → returned | cancelled
returned / rejected / cancelled are terminal
```

- Pending: borrower can cancel; listing owner can approve or reject.
- Approved: either party can cancel. The borrower can request a return; the lender can mark it returned directly.
- Return requested: the lender confirms receipt; either party can still cancel.
- `returned`, `rejected`, and `cancelled` are terminal.
- Invalid or repeated transitions are rejected.
- A transition and its audit event are committed atomically.

## 6. Automation contract

### Request notifications

- Loan creation and status changes cause the Next.js server to call an n8n webhook after the committed RPC returns the event payload.
- The relevant user is notified through a mock log.
- Requests are signed and failures are visible; no silent failure.
- Repeated delivery must not create duplicate business effects.

### Overdue reminders

The n8n contract treats both `approved` and `returnRequested` as still-borrowed states; a tool whose return is pending is not back in circulation. Overdue is computed at query time rather than stored as a status.

- n8n runs a scheduled workflow daily.
- n8n obtains the current global policy snapshot and overdue loans through a signed Next.js automation endpoint.
- `daily`: at most one reminder per UTC date while overdue.
- `once`: one reminder for the entire overdue period of a loan.
- The workflow writes reminder state back to PostgreSQL idempotently.
- Retries and an error workflow are required and must be tested.

### Bidirectional security

- Next.js → n8n and n8n → Next.js both use HMAC shared-secret verification with timestamp replay protection.
- Secrets exist only in environment variables or n8n credentials.
- Exported workflow JSON must not contain real secrets.

## 7. Definition of done

The assignment can be called complete only when:

1. Required public, authenticated, and admin behavior works end to end.
2. Function-level RBAC has real cross-user and privilege-escalation tests.
3. Both n8n workflows run successfully.
4. Signature verification, idempotency, retries, and error workflows have negative-path verification.
5. Source, exported workflow JSON, README, architecture, verification, and production-gap notes are present.
6. Setup works from a clean terminal by following the README.
7. Desktop and narrow-screen walkthroughs are complete, followed by user visual review.
8. Secret/privacy/history review is complete; publication and application remain separate approvals.

## 8. Explicit non-goals

- Payments, chat, maps, complex reviews, or real notification-provider integration
- Production deployment, AWS migration, Kubernetes, or a complex observability platform
- LLM features added merely to match a technology checklist
- Multi-tenant organizations, complex inventory, or fine-grained global time-zone support
- Per-item reminder policies or custom cron configuration
- Excess animation, a generic component library, or bonus work that displaces required behavior

## 9. Production notes boundary

The README may discuss backup, centralized logs, alerts, rate limiting, CSRF/OWASP review, secret rotation, and real notification channels as production improvements. It must not claim that these are already implemented, that LendLoop is a medical production system, or that it is HIPAA/GDPR compliant.
