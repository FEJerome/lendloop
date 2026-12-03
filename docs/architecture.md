# Planned Architecture

> Status: Next.js 15.5.29 and Clerk Core 3 authenticate real development users. The schema and `users.ensure/current`, `listings.listPublic/listMine/create`, and `loans.*` functions are deployed to the development deployment; loans include immutable lender snapshots, participant-scoped views, atomic listing allocation and audit events, and UTC date validation with the F1 ceilings (start ≤ today+365d, span ≤ 90d — backend push pending control-plane access). F4 return-pending loans count toward the lender's actionable badge. **Admin is implemented** (`convex/admin.ts`: listLoans/listListings/listUsers/softDeleteListing/setTrustedLender/getSettings/setOverdueReminderMode, all behind `requireAdmin`; `/admin` UI) with deterministic contract and mutation-red coverage; its real cloud walkthrough (including the `Valid Name` soft-delete acceptance) is pending Convex control-plane access. Tunnels and n8n automation remain unimplemented; their contract is `docs/features/automation-contract-draft.md`. Update this document to match actual implementation; do not turn planned behavior into a verification claim.

## 1. System shape

```text
Browser / Next.js
      |
      | Clerk authentication
      v
Clerk ----- signed user identity -----+
                                      |
Browser / Next.js --------------------+
      |                               |
      | Convex queries / mutations    | JWT verification
      v                               v
Convex functions and data <----- Clerk public-key verification
      |
      | signed action request through a tunnel
      v
Local n8n (Docker)
      |
      +--> mock notification log
      |
      +--> scheduled overdue workflow
              |
              | signed HTTP read + idempotent signed write-back
              v
           Convex HTTP endpoints
```

## 2. Responsibilities

### Next.js / TypeScript

- Public, authenticated, and admin views using App Router.
- Prefer server components by default; use client components only where interaction requires them.
- UI reflects authorization but is never the authorization boundary.

### Clerk

- Authenticates users and issues identity tokens.
- Convex verifies identity server-side.
- Initial admins come only from the server-side `ADMIN_CLERK_USER_IDS` allowlist.

### Convex

- Queries for scoped reads; mutations for transactional writes; actions for outbound HTTP.
- Enforces identity, ownership, role, state-transition, and listing-availability invariants.
- Stores users, listings, loans, loan events, global settings, and automation receipts.
- Exposes signed HTTP endpoints required by the overdue workflow.
- Remains the single source of truth for reminder configuration.

### n8n

- Runs locally in Docker.
- Handles request notifications and scheduled overdue reminders.
- Reads one policy snapshot per scheduled run.
- Writes mock notifications and reminder receipts.
- Implements retries and a visible error workflow.
- Stores secrets in credentials or environment variables, never in exported JSON.

### Tunnel

A local tunnel is required only for cloud Convex to reach local n8n. Its public URL does not establish trust; HMAC verification and replay-resistant request handling remain mandatory.

## 3. Authorization baseline

| Action | Required server-side identity |
|---|---|
| Public listing read | Anonymous allowed; owner data excluded |
| Create/update own listing | Authenticated owner |
| Request a loan | Authenticated non-owner |
| Approve/reject | Owner of the requested listing |
| Cancel pending loan | Borrower |
| Cancel approved loan | Borrower or lender |
| Mark returned | Borrower or lender |
| View personal request views | Only own related records |
| View all loans | Admin |
| Soft-delete any listing | Admin |
| Set Trusted Lender | Admin |
| Change reminder policy | Admin |

All protected queries and mutations must also reject anonymous callers and non-participants where applicable.

## 4. Transactional invariants

- Approval verifies listing availability and writes both the loan transition and `unavailable` status atomically.
- Every valid loan transition writes its audit event in the same mutation.
- Return/cancellation restores availability only if the listing is live and no other approved loan exists.
- Soft deletion never erases historical loans or events.
- A receipt's unique key is the final guard against duplicate automation effects.

## 5. Date and reminder semantics

- Loan dates are date-only and interpreted in UTC.
- Overdue is computed at query time; no scheduled status mutation is needed.
- `daily` permits one reminder per loan per UTC date while overdue.
- `once` permits one reminder for the loan's overdue period.
- `lastReminderAt` supports policy filtering; deterministic receipt keys protect retries and concurrent delivery.

## 6. Delivery artifacts still to be created

- Docker Compose configuration for n8n
- Exported workflow JSON without secrets
- Signed automation HTTP endpoints, notification dispatch action, and their tests
- Live automation verification (round trip, retries, error workflow, replay)
