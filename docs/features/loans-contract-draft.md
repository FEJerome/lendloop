# Loans task-level contract

> Status: accepted by the user and implemented on 2026-11-25. The 2026-11-25 independent loans gate remains PASS ([evidence](../evidence/2026-11-25-loans/index.md)). The 2026-11-27 follow-ups add the `returnRequested` two-step return, application-shell navigation, Active/History pagination, global pending signal, duplicate-active prevention, and conflict auto-rejection with handoff exemption; each has an independent review record in the [2026-11-27 UX evidence pack](../evidence/2026-11-27-loans-ux/index.md). Final user role/visual approval remains pending.
> Scope: loan requests, approval/rejection, cancellation, two-step return, owner-scoped request views, listing availability, and audit events.
> Explicitly outside this slice: n8n, notifications, admin UI, listing editing/deletion UI, payments, chat, and production deployment.

## 1. User-visible workflows

### Borrower

1. Sign in and browse available tools.
2. Choose another user's available listing.
3. Open `Request this tool`, enter a valid UTC start/end date, and submit.
4. See a clear confirmation and the new record under `My requests`.
5. Track `requested` / `approved` / `returnRequested` / `rejected` / `cancelled` / `returned` status.
6. While `requested` or `approved`, cancel when permitted.
7. While `approved`, request a return. While `returnRequested`, wait for the lender to confirm receipt and optionally cancel.

### Listing owner / lender

1. Open `Incoming requests` and see requests for owned listings only.
2. While a request is `requested`, approve or reject it.
3. After approval, see that the listing is unavailable for other approvals.
4. While `approved`, mark the loan returned directly (offline return) or cancel it.
5. While `returnRequested`, confirm receipt or cancel the loan.

### Anonymous visitor

- May browse public listing fields only.
- Must not see personal request views or loan action controls.
- Receives a stable sign-in entry or loading placeholder during authentication initialization.

## 2. Proposed data changes

Add the following immutable field to `loans` at creation:

- `lenderId: Id<"users">` — copied from the listing's current `ownerId`; never accepted from the browser.

Add an index:

- `by_lender: ["lenderId"]`.

Rationale:

- Efficient `Incoming requests` queries without per-listing N+1 reads.
- Direct server-side lender/participant checks.
- Listing ownership is not transferable in the current scope, so the snapshot cannot drift through an ownership-update feature.

No existing loan migration is required because no loans have been implemented or created.

Every loan transition also uses the existing `loanEvents` table:

- Creation: `fromStatus` absent, `toStatus = requested`.
- Later transition: actual previous and next status, current actor, and timestamp.
- Event insertion and the business transition occur in the same Convex mutation.

## 3. Proposed Convex function contracts

### Queries

#### `loans.listBorrowing`

- Requires an initialized current user.
- Uses `by_borrower` with the current user ID.
- Returns only loans where `borrowerId = currentUser`.
- Includes only display fields needed by the borrower view and the related public listing summary.

#### `loans.listIncoming`

- Requires an initialized current user.
- Uses `by_lender` with the current user ID.
- Returns only loans where `lenderId = currentUser`.
- Includes only display fields needed by the owner view and the related public listing summary.

#### Shared read rules

- Anonymous callers receive `Not authenticated`.
- Authenticated callers without a profile receive `User profile is not initialized`.
- A third party must not receive another user's loan through either view.
- Participant counterparty display names, if shown, may appear only in these authorized related views; public listing responses remain owner-free.

### Mutations

#### `loans.request`

Arguments:

```ts
{
  listingId: Id<"listings">;
  startDate: string; // YYYY-MM-DD, UTC date-only
  endDate: string;   // YYYY-MM-DD, UTC date-only
}
```

Server requirements:

1. Require an initialized current user.
2. Re-read the listing inside the mutation.
3. Require a live, `available`, non-deleted listing.
4. Reject `listing.ownerId === currentUser._id`.
5. Set `borrowerId` from the current user and `lenderId` from the listing owner; never trust client-supplied participant IDs.
6. Apply the complete date contract in §4.
7. Insert `requested` and its creation event atomically.
8. Reject a borrower who already has an active loan (`requested` / `approved` / `returnRequested`) for the same listing; re-request is allowed only after that loan reaches `cancelled` / `rejected` / `returned`. The public shelf shows the active state (`Requested` / `On loan` / `Return pending`) instead of another request action, and the mutation enforces the rule regardless of the UI.

#### `loans.approve`

- Only the loan's lender may call it.
- Loan must be `requested`.
- Re-read and require a live, available listing.
- In one mutation: `requested → approved`, listing `available → unavailable`, insert event.

#### `loans.reject`

- Only the loan's lender may call it.
- Loan must be `requested`.
- In one mutation: `requested → rejected`, insert event.
- Listing availability is unchanged.

#### `loans.cancel`

- For `requested`: borrower only; the lender must use `reject` instead.
- For `approved` and `returnRequested`: borrower or lender.
- Reject all other statuses and actors.
- For an approved or return-requested loan, restore listing availability only if the listing is not deleted and no other approved loan occupies it.
- Business transition, any availability change, and event are atomic.

#### `loans.requestReturn`

- Loan must be `approved`; only the borrower may call it.
- In one mutation: `approved → returnRequested`, insert an event with `fromStatus = approved`.
- Listing availability is unchanged and the tool remains unavailable while the return is pending.

#### `loans.markReturned`

- Loan must be `approved`; only the lender may call it, for an offline return that is already complete.
- In one mutation: `approved → returned`, insert the event, and restore availability only under the same live-listing/no-other-approved-loan conditions.
- A borrower calling it is rejected without partial writes.
- Returns `{ loanId, availabilityRestored }`.

#### `loans.confirmReturned`

- Loan must be `returnRequested`; only the lender may call it.
- In one mutation: `returnRequested → returned`, insert an event with `fromStatus = returnRequested`, and restore availability only under the same live-listing/no-other-approved-loan conditions.
- Returns `{ loanId, availabilityRestored }`.

#### Common mutation rules

- Re-read current state on every call; client-provided expected status is not proof.
- Reject repeated or illegal transitions without partial writes or extra events.
- Admin role alone grants no borrower/lender participant rights.
- n8n delivery is not claimed by this slice; an audit event is not a notification receipt.

## 4. Date contract — frontend and backend are both authoritative

### 4.1 Representation and current-day basis

- Dates are canonical `YYYY-MM-DD` strings interpreted as UTC date-only values.
- The request UI must display the active basis, for example: `Dates use UTC. Today is 2026-11-25.`
- Production code obtains the current UTC date from the real clock, not a hard-coded fixture.
- Pure date helpers should accept an optional clock/date for deterministic tests; production callers use the real current time.

### 4.2 Real calendar validation

Reject missing, malformed, and impossible values, including:

- empty strings;
- non-`YYYY-MM-DD` input;
- `2026-02-30`;
- month `00` or `13`;
- day `00` or a day outside the actual month;
- non-digit or timezone-suffixed input.

Validation must verify real calendar components, not rely on `Date.parse` rollover behavior. Canonical strings can then be compared lexicographically.

### 4.3 Range rules

For a new request:

```text
startDate >= currentUtcDate
endDate >= startDate
```

Therefore:

- Any start before the actual current UTC day is invalid.
- Any end before the actual current UTC day is necessarily invalid too.
- End before start is invalid even when both dates are in the future.
- Start = end is a valid single-day loan.
- Start = current UTC day is valid.
- Future valid ranges are allowed; no arbitrary maximum future date is added in this slice.

### 4.4 Date-picker and keyboard behavior

The request form must enforce all of the following:

- Start input is `required` and has `min = currentUtcDate`.
- End input is `required`; its `min` is the later of `currentUtcDate` and the selected start date.
- Changing start updates end's minimum immediately.
- If the current end becomes invalid after a start change, preserve the value and show a product-owned inline error; do not silently rewrite the user's dates.
- These rules apply to picker selection and manual keyboard entry.
- Native `min` attributes are only convenience constraints, not the complete validation mechanism.
- Form submission runs product validation and displays inline errors before any Convex mutation is attempted.

### 4.5 Midnight and stale-page behavior

- Recompute the current UTC day when the request form opens and again at submission.
- A page left open across UTC midnight must not submit a newly past start date merely because its old `min` was valid when rendered.
- The Convex mutation performs the final current-day check using the server clock, so direct API calls and stale browser state cannot bypass it.

### 4.6 Product-owned feedback

Use visible inline messages associated with the offending fields, for example:

- `Choose a start date.`
- `Start date cannot be before today (2026-11-25 UTC).`
- `Enter a real calendar date in YYYY-MM-DD format.`
- `End date must be on or after the start date.`

Do not rely solely on a browser-native validation bubble. No success message or loan row may appear after invalid input.

## 5. State and authorization matrix

The 2026-11-27 remediation adds `returnRequested` to the `loans.status` and `loanEvents` unions. No data migration was required because the status did not previously exist.

| Current state | Actor | Action | Result | Listing effect |
|---|---|---|---|---|
| No loan | Authenticated non-owner | Valid request | `requested` | None |
| `requested` | Borrower | Cancel | `cancelled` | None |
| `requested` | Lender | Approve | `approved` | `available → unavailable` |
| `requested` | Lender | Reject | `rejected` | None |
| `approved` | Borrower | Request return | `returnRequested` | None; stays unavailable |
| `approved` | Borrower or lender | Cancel | `cancelled` | Restore only if live and unoccupied |
| `approved` | Lender | Mark returned | `returned` | Restore only if live and unoccupied |
| `returnRequested` | Lender | Confirm return | `returned` | Restore only if live and unoccupied |
| `returnRequested` | Borrower or lender | Cancel | `cancelled` | Restore only if live and unoccupied |
| Any terminal state | Anyone | Any further transition | Reject | None |

Required negative authorization cases:

- Anonymous calls to every protected query/mutation.
- Authenticated but uninitialized profile.
- Requesting one's own listing.
- Requesting an unavailable or soft-deleted listing.
- Non-lender approving or rejecting.
- Lender cancelling a pending request instead of rejecting it.
- Borrower approving or rejecting.
- Borrower marking a loan returned or confirming a return.
- Unrelated third party reading, cancelling, or returning.
- Admin who is not a participant attempting participant-only actions.

## 6. Multiple pending requests and allocation

- Multiple `requested` loans may exist for one listing, but one borrower may hold only one active loan per listing (see request rule 8).
- Approving a request automatically rejects **other pending requests whose windows truly conflict** in the same mutation, with one audit event per rejected request and the lender as actor.
- Conflict = date ranges overlap. A handoff where one loan's `endDate` equals another's `startDate` is exempt, **except** two requests for the exact same single day, which always conflict. A single-day loan followed by another request starting that same day is exempt (user-approved boundary).
- Non-conflicting pending requests remain queued. While the listing is unavailable, no other request can be approved.
- A later return/cancellation restores availability only when no other approved loan occupies the listing.
- Rejected/cancelled/returned loans never consume availability.
- The incoming-request card tells the lender in advance: `Approving this will auto-reject N conflicting requests.` Approval returns `autoRejectedCount`, and the success message reports it.

The key race contract is that approval rechecks listing availability inside the same mutation that changes the loan and listing. A button disabled in the browser is not an allocation guard.

## 7. UI contract

### Application shell and navigation

- At 1024px and wider, a left sidebar offers `Browse tools` and `My workshop`, with the current view highlighted.
- Below 1024px, the same two items become top navigation tabs.
- Anonymous visitors do not see `My workshop`; the public shelf and sign-in entry keep their existing behavior.
- `Browse tools` contains the public catalog and explanation sections; `My workshop` is a separate view, not appended below the public page.

### Workshop navigation

Use three clearly labeled views:

- `My listings`;
- `My requests`;
- `Incoming requests`.

Do not keep appending all loan sections indefinitely below the existing long page.

### Request list governance

- `My requests` and `Incoming requests` split records into an **Active** group (`requested`, `approved`, `returnRequested`) and a collapsed **History** group (`rejected`, `cancelled`, `returned`).
- Both groups preserve creation-time descending order.
- Each group shows a maximum of five rows per page, a `Showing X of Y` count, and `Load more` when more rows exist.
- History is collapsed by default and applies the same limit after expansion.
- Existing empty-state guidance remains.

### Pending-request signal

- The `Incoming requests` tab shows a badge with the count of `requested` loans; zero hides it.
- The workshop shows `N requests waiting for your review` when N is greater than zero.
- Both derive from the existing Convex subscription and must update without a page refresh.
- A borrower's `returnRequested` row shows `Awaiting lender confirmation`.

### Public listing actions

- Anonymous: stable sign-in entry/loading state; no request mutation control.
- Signed-in non-owner: `Request this tool` only for live available listings.
- Owner: identify the row as their own listing; do not offer self-request.
- Unavailable listing: no request action and a clear status label.

### Request and status feedback

Every successful action states both result and next step, for example:

- `Request sent. The owner can now respond in Incoming requests.`
- `Loan approved. This tool is unavailable until it is returned or cancelled.`
- `Return requested. The lender can now confirm receipt.` after a borrower's return request.
- `Return confirmed. This tool is available on the public shelf again.` only when the mutation confirms restoration; otherwise state that the listing was not returned to the public shelf.
- Pending cancellation states that availability was unchanged; approved cancellation uses the same actual-availability rule as return.

### Validation guidance carried from the baseline walkthrough

- Preserve a stable sign-in entry or loading placeholder during authentication initialization.
- Show listing name/description limits before submission.
- Show UTC/current-day and range guidance in the request form.
- Prefer product-owned inline errors over native-only browser bubbles.

### Empty states

Each request view explains its purpose and next action rather than showing a blank list.

## 8. Deterministic acceptance tests

### Request and dates

| ID | Contract |
|---|---|
| `LOAN-REQ-01` | Valid non-owner request assigns server-derived borrower/lender and writes one creation event |
| `LOAN-REQ-02` | Participant views return exact display-field and related public-listing whitelists |
| `LOAN-REQ-03` | Unavailable and soft-deleted listings reject new requests without writes |
| `LOAN-REQ-04` | Duplicate active requests per borrower/listing reject with zero writes; terminal re-request and other borrowers allowed |
| `LOAN-DATE-11` | Conflict/handoff helper matches overlap, handoff exemption, and same-single-day boundaries |
| `LOAN-DATE-01` | Missing/malformed dates reject without loan/event writes |
| `LOAN-DATE-02` | Impossible calendar dates reject without rollover acceptance |
| `LOAN-DATE-03` | Start before current UTC day rejects, including direct mutation calls |
| `LOAN-DATE-04` | End before start rejects even when both are future dates |
| `LOAN-DATE-05` | Start = end creates a valid single-day request |
| `LOAN-DATE-06` | Start = current UTC day is accepted |
| `LOAN-DATE-07` | Valid future range is accepted |
| `LOAN-DATE-08` | UI start/end min attributes and start-change behavior match the current UTC day/range |
| `LOAN-DATE-09` | Stale-page/midnight helper tests use the submission-time day, not the initial-render day |
| `LOAN-DATE-10` | Invalid UI input shows product-owned inline feedback and performs no mutation |

### Authorization and state

| ID | Contract |
|---|---|
| `LOAN-AUTH-01` | Anonymous protected calls reject with `Not authenticated` |
| `LOAN-AUTH-02` | Uninitialized authenticated profiles reject |
| `LOAN-AUTH-03` | Self-request, non-lender approval/rejection, and borrower approval/rejection reject |
| `LOAN-AUTH-04` | Third-party reads/actions reject; admin role alone does not bypass participation |
| `LOAN-AUTH-05` | Borrower one-step return and borrower return confirmation reject without writes |
| `LOAN-STATE-01` | Every legal transition succeeds with the correct actor |
| `LOAN-STATE-02` | Every illegal/repeated transition rejects without partial writes/events across requested/approved/returnRequested |
| `LOAN-STATE-03` | Pending cancellation is borrower-only; approved cancellation is participant-only |
| `LOAN-STATE-04` | Terminal states remain terminal |
| `LOAN-STATE-05` | Borrower return request and lender confirmation produce exact two-step events |
| `LOAN-STATE-06` | Either participant may cancel a return-requested loan with availability restored |

### Availability and audit

| ID | Contract |
|---|---|
| `LOAN-TXN-01` | Approval changes loan/listing/event atomically |
| `LOAN-TXN-02` | Two pending approvals cannot both allocate the listing |
| `LOAN-TXN-03` | Reject and pending cancel do not alter availability |
| `LOAN-TXN-04` | Approved cancel/return restores availability exactly once |
| `LOAN-TXN-05` | Soft-deleted listings never become public again through cancel/return |
| `LOAN-TXN-06` | Each successful transition has exactly one matching actor/event; failed transitions have none |
| `LOAN-TXN-10` | Approval auto-rejects true conflicts with audit events and preserves handoffs |
| `LOAN-TXN-11` | Same-single-day requests conflict; single-day handoff is exempt |
| `LOAN-TXN-08` | Requesting a return leaves the listing unavailable and publicly hidden |
| `LOAN-TXN-09` | Return confirmation restores only live, unoccupied listings and reports the real result |
| `LOAN-UI-01` | Cancel/return feedback matches pending, restored, deleted, and occupied availability outcomes |
| `LOAN-UI-02` | Real browser proves sidebar/top navigation, Active/History pagination, and the real-time pending signal |

## 9. Minimum mutation-red additions

The existing mutation harness must be extended for at least these targeted defects, each with a defect-specific expected failure signature:

1. Self-request ownership check removed.
2. Lender-only approval check removed.
3. Approval availability check removed, allowing double allocation.
4. Past-start validation removed.
5. Loan event insertion removed from approval.
6. Deleted-listing guard removed from availability restoration.
7. Participant query exposes internal loan fields beyond the display whitelist.
8. Return/cancel feedback announces public availability when the mutation reports no restoration.
9. Borrower is allowed to call `markReturned`.
10. Borrower is allowed to call `confirmReturned`.
11. `requestReturn` incorrectly restores listing availability.

A nonzero test exit without the expected assertion signature remains `INVALID RED`.

## 10. Real A/B role acceptance path

Use the existing synthetic `Walkthrough A Hammer` and the two real development users; do not delete existing listings or reset sessions.

1. Anonymous sees the hammer as available and cannot request it.
2. B requests a valid current/future UTC range and sees it in `My requests`.
3. B cannot approve it; A sees it in `Incoming requests`.
4. A approves; the public listing becomes unavailable and no second approval can allocate it.
5. A and B see the approved state only in their respective related views.
6. B requests return; the status becomes `Return pending`, the listing stays unavailable, and A sees `Confirm return`.
7. A confirms; the listing becomes available again and both history views show `Returned`.
8. A separate loan covers the lender's one-step `Mark returned` path from `Approved`.
9. Repeat paths cover rejection, pending cancellation, approved cancellation, invalid dates, and no duplicate events.
10. Desktop 1440 and mobile 390 role walkthrough checks visible guidance, inline errors, empty states, navigation, list groups, and next-step feedback.

Final live acceptance requires zero console/page errors, no unexpected duplicate loan/listing effects, and an independent code/verification review before user visual approval.

## 11. Stop lines and implementation sequence

1. Convert these IDs into executable deterministic contracts and final function names.
2. Implement Convex functions and the minimum mutation-red set.
3. Implement the three workshop views and complete date/UX behavior.
4. Run real A/B role acceptance and verifier-negative paths.
5. Obtain independent review, then user role/visual approval.

No n8n/admin implementation, notification-success claim, commit, push, or publication is authorized by this draft.
