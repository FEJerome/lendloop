# Admin contract (accepted for implementation, 2026-12-03)

> Status: accepted for implementation under the user's standing "proceed autonomously, final review at the end" authorization (2026-12-03). All decisions logged here for the final review.
> Sources: `docs/requirements.md` §2 Administrators, §3 admin bootstrap, §4 data model.

## Scope

Four admin behaviors plus function-level RBAC negative tests. No admin role self-elevation path may exist anywhere.

1. **Soft-delete any listing** (`deletedAt`).
2. **View all loans** across users.
3. **Mark / unmark a lender as Trusted Lender** (`users.trustedLender`).
4. **Configure the global overdue reminder policy** (`daily | once`, default `daily` with zero manual initialization).

Out of scope: listing editing, admin participation in loans (admins are never loan participants), hard deletion, per-item reminder overrides, real notification providers.

## Function design (Convex)

New file `convex/admin.ts`; guard helper in `convex/lib/auth.ts`:

```ts
export async function requireAdmin(ctx) {
  const user = await requireCurrentUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Admin access required");
  return user;
}
```

Role source of truth stays `ensureCurrentUser` + `ADMIN_CLERK_USER_IDS` (server-side allowlist, promotion AND demotion on every ensure). No mutation may set `role` directly.

| Function | Type | Behavior |
|---|---|---|
| `admin.listLoans` | query | Admin only. Every loan, newest first, with listing name and both parties' displayName. Explicit field whitelist; no clerkUserId exposure. |
| `admin.softDeleteListing` | mutation | Admin only. Sets `deletedAt=now`; repeat delete is a no-op (idempotent). Public discovery and new requests already exclude deleted rows; active loans and all history/audit events are retained. Availability restoration still honors the existing not-deleted rule. |
| `admin.setTrustedLender` | mutation | Admin only. `{ userId, trusted: boolean }`; target must exist. |
| `admin.getSettings` | query | Admin only. Returns `{ overdueReminderMode, updatedAt? }`; missing row ⇒ `{ overdueReminderMode: "daily" }`, no insert required. |
| `admin.setOverdueReminderMode` | mutation | Admin only. `daily | once`; inserts or patches the singleton with `updatedBy`=caller admin and `updatedAt`. |

Every admin function rejects non-admin callers (including anonymous) with `Admin access required` and **zero writes**.

## UI

- `/admin` route in the app shell; navigation entry rendered only when `users.current.role === "admin"`.
- Sections: Loans (full table), Listings (with soft-delete), Users (trusted-lender toggle), Settings (daily/once radio).
- Non-admin visitors see an explicit "Admin access required" view; hiding the entry is never the only guard.

## Verification plan

- **Contracts (convex-test)**: non-admin/anonymous rejection with zero writes for every admin function; soft-delete idempotence, public exclusion, history/event retention, deleted-listing availability rule; trustedLender flip; settings default daily, mode switch, updatedBy/updatedAt; allowlist promotion/demotion remains the only role path.
- **Mutation-red probes**: non-admin soft-delete allowed; non-admin settings write allowed.
- **Real A/B (requires Convex control plane)**: admin account allowlisted via `ADMIN_CLERK_USER_IDS` in the dev deployment, full UI walkthrough, and the retained `Valid Name` listing as the real soft-delete acceptance object. **Blocked until network access to the Convex control plane is restored**; deterministic coverage proceeds first.

## Decision log (autonomous, for final review)

- Soft delete does NOT cancel active loans (requirements: no silent cascade); historical availability rules already handle deleted listings.
- `Valid Name` (accidental exploration listing) is retained as the designated real soft-delete acceptance object (user-ruled 2026-12-03).
- Settings reads never require a seed row; first write creates the singleton.

### Implementation addenda (2026-12-03, accepted by the orchestrator)

- **Two supporting read-only queries** `admin.listListings` / `admin.listUsers` were added: the contracted Listings and Users UI sections have no data source in the original five-function table. Both are admin-gated with explicit field whitelists (no clerkUserId) and the same rejection/zero-write tests. This is contract-UI enablement, not a semantic change.
- **Anonymous callers** are rejected earlier by `requireCurrentUser` with "Not authenticated"; "Admin access required" applies to authenticated non-admin users. Both paths are tested with zero writes.
- `convex/_generated/api.d.ts` was patched by hand to declare the admin module because `npx convex codegen` needs control-plane access (currently unreachable). Runtime dispatch uses `anyApi` and is unaffected; rerun `npx convex codegen` after network recovery to regenerate.
- Soft delete has no confirmation dialog (contract did not require one); deleted rows show a disabled "Deleted" state rather than disappearing from the admin table.
