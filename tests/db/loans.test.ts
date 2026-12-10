import { describe, expect, it } from "vitest";
import {
  anonClient,
  loadContext,
  pgQuery,
  rpc,
  todayPlus,
  userClient,
  type RpcResult,
} from "./helpers/clients";

type NotificationPayload = {
  event_id: string;
  loan_id: string;
  type: string;
  listing_name: string;
  recipient_profile_id: string;
  recipient_display_name: string;
  message: string;
};

type RequestResult = { loan_id: string; event_id: string; notification: NotificationPayload };
type ApproveResult = RequestResult & {
  auto_rejected_count: number;
  auto_rejections: Array<{ loan_id: string; event_id: string; notification: NotificationPayload }>;
};
type TransitionResult = RequestResult & { availability_restored?: boolean | null };

let toolCounter = 0;

async function createListing(name?: string): Promise<string> {
  toolCounter += 1;
  const result = await rpc<{ listing_id: string }>(userClient("lender"), "create_listing", {
    p_name: name ?? `Loan tool ${toolCounter} ${crypto.randomUUID().slice(0, 8)}`,
    p_category: "DIY & repair",
    p_condition: "good",
    p_description: "A well-kept tool for loan tests.",
  });
  if (result.error || !result.data) throw new Error(`create_listing failed: ${result.error?.message}`);
  return result.data.listing_id;
}

async function requestLoan(
  listingId: string,
  borrower: "borrower" | "borrower2" | "outsider" = "borrower",
  start = todayPlus(1),
  end = todayPlus(3),
): Promise<RpcResult<RequestResult>> {
  return rpc<RequestResult>(userClient(borrower), "request_loan", {
    p_listing_id: listingId,
    p_start_date: start,
    p_end_date: end,
  });
}

async function mustRequest(
  listingId: string,
  borrower: "borrower" | "borrower2" | "outsider" = "borrower",
  start = todayPlus(1),
  end = todayPlus(3),
): Promise<RequestResult> {
  const result = await requestLoan(listingId, borrower, start, end);
  if (result.error || !result.data) throw new Error(`request_loan failed: ${result.error?.message}`);
  return result.data;
}

async function loanStatus(loanId: string): Promise<string> {
  const rows = await pgQuery<{ status: string }>("select status from public.loans where id = $1", [loanId]);
  return rows[0].status;
}

async function listingState(listingId: string): Promise<{ status: string; deleted_at: string | null }> {
  const rows = await pgQuery<{ status: string; deleted_at: string | null }>(
    "select status, deleted_at from public.listings where id = $1",
    [listingId],
  );
  return rows[0];
}

async function loanEvents(loanId: string) {
  return pgQuery<{ actor_id: string; from_status: string | null; to_status: string }>(
    "select actor_id, from_status, to_status from public.loan_events where loan_id = $1 order by created_at, id",
    [loanId],
  );
}

describe("loan state machine", () => {
  it("runs the full happy path with audit events and notification payloads", async () => {
    const ctx = loadContext();
    const listingId = await createListing("Happy path drill");
    const requested = await mustRequest(listingId);

    // request -> lender notification with the frozen recipient rule.
    expect(requested.notification).toMatchObject({
      loan_id: requested.loan_id,
      type: "requested",
      listing_name: "Happy path drill",
      recipient_profile_id: ctx.users.lender.id,
      recipient_display_name: ctx.users.lender.displayName,
      message: `${ctx.users.borrower.displayName} requested to borrow "Happy path drill".`,
    });

    const approved = await rpc<ApproveResult>(userClient("lender"), "approve_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(approved.error).toBeNull();
    expect(approved.data!.auto_rejected_count).toBe(0);
    expect(approved.data!.notification).toMatchObject({
      type: "approved",
      recipient_profile_id: ctx.users.borrower.id,
      message: 'Your request to borrow "Happy path drill" was approved.',
    });
    expect((await listingState(listingId)).status).toBe("unavailable");

    const returnRequested = await rpc<TransitionResult>(userClient("borrower"), "request_return", {
      p_loan_id: requested.loan_id,
    });
    expect(returnRequested.error).toBeNull();
    expect(returnRequested.data!.notification).toMatchObject({
      type: "returnRequested",
      recipient_profile_id: ctx.users.lender.id,
      message: `${ctx.users.borrower.displayName} requested to return "Happy path drill".`,
    });
    // The tool is still out: availability must NOT be restored yet.
    expect((await listingState(listingId)).status).toBe("unavailable");

    const confirmed = await rpc<TransitionResult>(userClient("lender"), "confirm_returned", {
      p_loan_id: requested.loan_id,
    });
    expect(confirmed.error).toBeNull();
    expect(confirmed.data!.availability_restored).toBe(true);
    expect(confirmed.data!.notification).toMatchObject({
      type: "returned",
      recipient_profile_id: ctx.users.borrower.id,
      message: 'The loan of "Happy path drill" was marked as returned.',
    });
    expect((await listingState(listingId)).status).toBe("available");

    const events = await loanEvents(requested.loan_id);
    expect(events.map((e) => [e.from_status, e.to_status])).toEqual([
      [null, "requested"],
      ["requested", "approved"],
      ["approved", "returnRequested"],
      ["returnRequested", "returned"],
    ]);
    expect(events.every((e) => [ctx.users.borrower.id, ctx.users.lender.id].includes(e.actor_id))).toBe(true);

    const loan = await pgQuery<{ decided_at: string | null; returned_at: string | null }>(
      "select decided_at, returned_at from public.loans where id = $1",
      [requested.loan_id],
    );
    expect(loan[0].decided_at).not.toBeNull();
    expect(loan[0].returned_at).not.toBeNull();
  });

  it("supports lender reject and treats rejected as terminal", async () => {
    const listingId = await createListing();
    const requested = await mustRequest(listingId);

    const rejected = await rpc<TransitionResult>(userClient("lender"), "reject_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(rejected.error).toBeNull();
    expect(await loanStatus(requested.loan_id)).toBe("rejected");
    expect((await listingState(listingId)).status).toBe("available");

    const reApprove = await rpc(userClient("lender"), "approve_loan", { p_loan_id: requested.loan_id });
    expect(reApprove.error?.message).toContain("Only a requested loan can be approved");
    const cancelRejected = await rpc(userClient("borrower"), "cancel_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(cancelRejected.error?.message).toContain(
      "Only a requested, approved, or return-requested loan can be cancelled",
    );
  });

  it("lets the borrower cancel a pending request without touching availability", async () => {
    const listingId = await createListing();
    const requested = await mustRequest(listingId);

    const cancelled = await rpc<TransitionResult>(userClient("borrower"), "cancel_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(cancelled.error).toBeNull();
    expect(cancelled.data!.availability_restored).toBeNull();
    expect(await loanStatus(requested.loan_id)).toBe("cancelled");
    expect((await listingState(listingId)).status).toBe("available");

    // The lender cannot cancel a pending request on the borrower's behalf.
    const second = await mustRequest(listingId);
    const lenderCancel = await rpc(userClient("lender"), "cancel_loan", { p_loan_id: second.loan_id });
    expect(lenderCancel.error?.message).toContain("Only the borrower can cancel a pending loan");
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: second.loan_id });
  });

  it("lets either participant cancel an approved loan and restores availability", async () => {
    const byBorrower = await createListing();
    const first = await mustRequest(byBorrower);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: first.loan_id });
    const cancelledByBorrower = await rpc<TransitionResult>(userClient("borrower"), "cancel_loan", {
      p_loan_id: first.loan_id,
    });
    expect(cancelledByBorrower.error).toBeNull();
    expect(cancelledByBorrower.data!.availability_restored).toBe(true);
    expect((await listingState(byBorrower)).status).toBe("available");

    const byLender = await createListing();
    const second = await mustRequest(byLender);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: second.loan_id });
    const cancelledByLender = await rpc<TransitionResult>(userClient("lender"), "cancel_loan", {
      p_loan_id: second.loan_id,
    });
    expect(cancelledByLender.error).toBeNull();
    expect(cancelledByLender.data!.availability_restored).toBe(true);

    // An unrelated user can never cancel.
    const third = await createListing();
    const thirdLoan = await mustRequest(third);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: thirdLoan.loan_id });
    const outsiderCancel = await rpc(userClient("outsider"), "cancel_loan", {
      p_loan_id: thirdLoan.loan_id,
    });
    expect(outsiderCancel.error?.message).toContain("Only a loan participant can cancel an approved loan");
    await rpc(userClient("lender"), "mark_returned", { p_loan_id: thirdLoan.loan_id });
  });

  it("supports the lender one-step return and the returnRequested cancel path", async () => {
    const direct = await createListing();
    const first = await mustRequest(direct);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: first.loan_id });
    const marked = await rpc<TransitionResult>(userClient("lender"), "mark_returned", {
      p_loan_id: first.loan_id,
    });
    expect(marked.error).toBeNull();
    expect(marked.data!.availability_restored).toBe(true);
    expect(await loanStatus(first.loan_id)).toBe("returned");
    expect((await listingState(direct)).status).toBe("available");

    const second = await createListing();
    const secondLoan = await mustRequest(second);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: secondLoan.loan_id });
    await rpc(userClient("borrower"), "request_return", { p_loan_id: secondLoan.loan_id });
    const cancelled = await rpc<TransitionResult>(userClient("lender"), "cancel_loan", {
      p_loan_id: secondLoan.loan_id,
    });
    expect(cancelled.error).toBeNull();
    expect(cancelled.data!.availability_restored).toBe(true);
    expect(await loanStatus(secondLoan.loan_id)).toBe("cancelled");
    expect((await listingState(second)).status).toBe("available");
  });

  it("does not restore availability when the listing was soft-deleted meanwhile", async () => {
    const listingId = await createListing();
    const requested = await mustRequest(listingId);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: requested.loan_id });
    await rpc(userClient("admin"), "admin_soft_delete_listing", { p_listing_id: listingId });

    const returned = await rpc<TransitionResult>(userClient("lender"), "mark_returned", {
      p_loan_id: requested.loan_id,
    });
    expect(returned.error).toBeNull();
    expect(returned.data!.availability_restored).toBe(false);
    const state = await listingState(listingId);
    expect(state.status).toBe("unavailable");
    expect(state.deleted_at).not.toBeNull();

    // Soft deletion retains loan and audit history.
    expect((await loanEvents(requested.loan_id)).length).toBeGreaterThanOrEqual(3);
  });
});

describe("loan authorization and validation", () => {
  it("rejects anonymous calls and unknown loans", async () => {
    const listingId = await createListing();
    const anon = await rpc(anonClient(), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(2),
    });
    // anon has no EXECUTE grant on the state-machine RPCs: denied before the
    // function body runs (defense in depth on top of the auth.uid() check).
    expect(anon.error?.message).toMatch(/permission denied|Not authenticated/);

    const missing = await rpc(userClient("lender"), "approve_loan", { p_loan_id: crypto.randomUUID() });
    expect(missing.error?.message).toContain("Loan not found");
  });

  it("rejects self-borrowing and non-owner approval/rejection", async () => {
    const listingId = await createListing();

    const selfRequest = await rpc(userClient("lender"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(2),
    });
    expect(selfRequest.error?.message).toContain("You cannot request your own listing");

    const requested = await mustRequest(listingId);
    const borrowerApprove = await rpc(userClient("borrower"), "approve_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(borrowerApprove.error?.message).toContain("Only the listing owner can approve this loan");
    const outsiderReject = await rpc(userClient("outsider"), "reject_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(outsiderReject.error?.message).toContain("Only the listing owner can reject this loan");
    // An admin who is not the listing owner still cannot approve: visibility
    // does not make the admin a participant.
    const adminApprove = await rpc(userClient("admin"), "approve_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(adminApprove.error?.message).toContain("Only the listing owner can approve this loan");

    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: requested.loan_id });
  });

  it("keeps return transitions with their contracted actors", async () => {
    const listingId = await createListing();
    const requested = await mustRequest(listingId);
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: requested.loan_id });

    const lenderRequestReturn = await rpc(userClient("lender"), "request_return", {
      p_loan_id: requested.loan_id,
    });
    expect(lenderRequestReturn.error?.message).toContain("Only the borrower can request a return");

    const earlyConfirm = await rpc(userClient("lender"), "confirm_returned", {
      p_loan_id: requested.loan_id,
    });
    expect(earlyConfirm.error?.message).toContain("Only a return-requested loan can be confirmed");

    const borrowerMarkReturned = await rpc(userClient("borrower"), "mark_returned", {
      p_loan_id: requested.loan_id,
    });
    expect(borrowerMarkReturned.error?.message).toContain("Only the lender can mark this loan returned");

    await rpc(userClient("borrower"), "request_return", { p_loan_id: requested.loan_id });
    const outsiderConfirm = await rpc(userClient("outsider"), "confirm_returned", {
      p_loan_id: requested.loan_id,
    });
    expect(outsiderConfirm.error?.message).toContain("Only the lender can confirm this return");

    const doubleRequestReturn = await rpc(userClient("borrower"), "request_return", {
      p_loan_id: requested.loan_id,
    });
    expect(doubleRequestReturn.error?.message).toContain("Only an approved loan can be requested for return");

    await rpc(userClient("lender"), "confirm_returned", { p_loan_id: requested.loan_id });
    const lateCancel = await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: requested.loan_id });
    expect(lateCancel.error?.message).toContain(
      "Only a requested, approved, or return-requested loan can be cancelled",
    );
  });

  it("enforces the date contract: past start, inverted range, one-year ceiling, 90-day span, malformed input", async () => {
    const listingId = await createListing();

    const pastStart = await requestLoan(listingId, "borrower", todayPlus(-1), todayPlus(1));
    expect(pastStart.error?.message).toContain("Start date cannot be before today");

    const inverted = await requestLoan(listingId, "borrower", todayPlus(5), todayPlus(2));
    expect(inverted.error?.message).toContain("End date must be on or after the start date");

    const tooFarOut = await requestLoan(listingId, "borrower", todayPlus(366), todayPlus(367));
    expect(tooFarOut.error?.message).toContain("Start date cannot be more than one year from today");

    const exactlyOneYear = await requestLoan(listingId, "borrower", todayPlus(365), todayPlus(365));
    expect(exactlyOneYear.error).toBeNull();
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: exactlyOneYear.data!.loan_id });

    const tooLong = await requestLoan(listingId, "borrower", todayPlus(1), todayPlus(92));
    expect(tooLong.error?.message).toContain("Loan period cannot exceed 90 days");

    const exactly90 = await requestLoan(listingId, "borrower", todayPlus(1), todayPlus(91));
    expect(exactly90.error).toBeNull();
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: exactly90.data!.loan_id });

    // Malformed dates are rejected by the date type itself.
    const malformed = await rpc(userClient("borrower"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: "2026-13-40",
      p_end_date: todayPlus(2),
    });
    expect(malformed.error).not.toBeNull();
  });

  it("prevents duplicate active requests and re-requests after terminal states", async () => {
    const listingId = await createListing();
    const first = await mustRequest(listingId);

    const duplicate = await requestLoan(listingId);
    expect(duplicate.error?.message).toContain("already have an active request or loan");

    await rpc(userClient("lender"), "reject_loan", { p_loan_id: first.loan_id });
    const second = await requestLoan(listingId);
    expect(second.error).toBeNull();
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: second.data!.loan_id });
  });

  it("rejects requests on unavailable or deleted listings", async () => {
    const unavailable = await createListing();
    const occupying = await mustRequest(unavailable, "borrower");
    await rpc(userClient("lender"), "approve_loan", { p_loan_id: occupying.loan_id });

    const whileOccupied = await requestLoan(unavailable, "borrower2");
    expect(whileOccupied.error?.message).toContain("Listing is not available for a new loan request");
    await rpc(userClient("lender"), "mark_returned", { p_loan_id: occupying.loan_id });

    const deleted = await createListing();
    await rpc(userClient("admin"), "admin_soft_delete_listing", { p_listing_id: deleted });
    const onDeleted = await requestLoan(deleted, "borrower2");
    expect(onDeleted.error?.message).toContain("Listing is not available for a new loan request");
  });

  it("auto-rejects overlapping requests on approve but keeps handoff windows queued", async () => {
    const ctx = loadContext();
    const listingId = await createListing("Conflict drill");

    const target = await mustRequest(listingId, "borrower", todayPlus(10), todayPlus(14));
    const overlapping = await mustRequest(listingId, "borrower2", todayPlus(12), todayPlus(16));
    const handoff = await mustRequest(listingId, "outsider", todayPlus(14), todayPlus(18));

    const approved = await rpc<ApproveResult>(userClient("lender"), "approve_loan", {
      p_loan_id: target.loan_id,
    });
    expect(approved.error).toBeNull();
    expect(approved.data!.auto_rejected_count).toBe(1);
    expect(approved.data!.auto_rejections[0].loan_id).toBe(overlapping.loan_id);
    expect(approved.data!.auto_rejections[0].notification).toMatchObject({
      type: "rejected",
      recipient_profile_id: ctx.users.borrower2.id,
      message: 'Your request to borrow "Conflict drill" was rejected.',
    });

    expect(await loanStatus(target.loan_id)).toBe("approved");
    expect(await loanStatus(overlapping.loan_id)).toBe("rejected");
    expect(await loanStatus(handoff.loan_id)).toBe("requested");

    // Audit events: one approval, one auto-rejection, all by the lender.
    const overlapEvents = await loanEvents(overlapping.loan_id);
    expect(overlapEvents.at(-1)).toMatchObject({
      actor_id: ctx.users.lender.id,
      from_status: "requested",
      to_status: "rejected",
    });

    // The queued handoff cannot be approved while the listing is occupied.
    const secondApproval = await rpc(userClient("lender"), "approve_loan", {
      p_loan_id: handoff.loan_id,
    });
    expect(secondApproval.error?.message).toContain("Listing is no longer available for approval");

    // Cleanup.
    await rpc(userClient("lender"), "mark_returned", { p_loan_id: target.loan_id });
    await rpc(userClient("outsider"), "cancel_loan", { p_loan_id: handoff.loan_id });
  });

  it("treats two requests for the exact same single day as conflicting", async () => {
    const listingId = await createListing();
    const first = await mustRequest(listingId, "borrower", todayPlus(20), todayPlus(20));
    const sameDay = await mustRequest(listingId, "borrower2", todayPlus(20), todayPlus(20));

    const approved = await rpc<ApproveResult>(userClient("lender"), "approve_loan", {
      p_loan_id: first.loan_id,
    });
    expect(approved.error).toBeNull();
    expect(approved.data!.auto_rejected_count).toBe(1);
    expect(await loanStatus(sameDay.loan_id)).toBe("rejected");

    await rpc(userClient("lender"), "mark_returned", { p_loan_id: first.loan_id });
  });

  it("serializes concurrent approvals on one listing so double allocation is impossible", async () => {
    const listingId = await createListing("Race drill");
    // Non-overlapping windows: neither auto-rejects the other, so both stay
    // pending and race for the same listing row lock.
    const first = await mustRequest(listingId, "borrower", todayPlus(30), todayPlus(32));
    const second = await mustRequest(listingId, "borrower2", todayPlus(40), todayPlus(42));

    const [a, b] = await Promise.all([
      rpc(userClient("lender"), "approve_loan", { p_loan_id: first.loan_id }),
      rpc(userClient("lender"), "approve_loan", { p_loan_id: second.loan_id }),
    ]);

    const succeeded = [a, b].filter((r) => !r.error);
    const failed = [a, b].filter((r) => r.error);
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].error?.message).toContain("Listing is no longer available for approval");

    const approvedCount = await pgQuery<{ count: string }>(
      "select count(*)::text as count from public.loans where listing_id = $1 and status = 'approved'",
      [listingId],
    );
    expect(approvedCount[0].count).toBe("1");
    expect((await listingState(listingId)).status).toBe("unavailable");

    // A repeated approve of the already-approved loan also fails cleanly.
    const winner = succeeded[0].data as { loan_id: string };
    const reApprove = await rpc(userClient("lender"), "approve_loan", { p_loan_id: winner.loan_id });
    expect(reApprove.error?.message).toContain("Only a requested loan can be approved");

    // Cleanup.
    await rpc(userClient("lender"), "mark_returned", { p_loan_id: winner.loan_id });
    const loser = failed[0] === a ? second : first;
    await rpc(userClient(loser === first ? "borrower" : "borrower2"), "cancel_loan", {
      p_loan_id: loser.loan_id,
    });
  });

  it("scopes participant list views to the caller and joins counterparty names", async () => {
    const ctx = loadContext();
    const listingId = await createListing("View rake");
    const requested = await mustRequest(listingId);

    const borrowing = await rpc<Array<Record<string, unknown>>>(userClient("borrower"), "list_my_borrowing");
    expect(borrowing.error).toBeNull();
    const mine = borrowing.data!.find((row) => row.id === requested.loan_id);
    expect(mine).toMatchObject({
      listing_id: listingId,
      status: "requested",
      counterparty_name: ctx.users.lender.displayName,
    });
    expect((mine!.listing as Record<string, unknown>).name).toBe("View rake");

    const incoming = await rpc<Array<Record<string, unknown>>>(userClient("lender"), "list_incoming_requests");
    const incomingRow = incoming.data!.find((row) => row.id === requested.loan_id);
    expect(incomingRow).toMatchObject({ counterparty_name: ctx.users.borrower.displayName });

    const outsiderView = await rpc<Array<Record<string, unknown>>>(userClient("outsider"), "list_incoming_requests");
    expect(outsiderView.data!.some((row) => row.id === requested.loan_id)).toBe(false);

    const anonView = await rpc(anonClient(), "list_my_borrowing");
    expect(anonView.error?.message).toMatch(/permission denied|Not authenticated/);

    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: requested.loan_id });
  });
});

describe("listing creation validation", () => {
  it("enforces name/description lengths and category/condition enums", async () => {
    const asBorrower = userClient("borrower");

    const shortName = await rpc(asBorrower, "create_listing", {
      p_name: "x",
      p_category: "Garden",
      p_condition: "good",
      p_description: "A perfectly fine description.",
    });
    expect(shortName.error?.message).toContain("Tool name must be between 2 and 80 characters");

    const shortDescription = await rpc(asBorrower, "create_listing", {
      p_name: "Valid name",
      p_category: "Garden",
      p_condition: "good",
      p_description: "short",
    });
    expect(shortDescription.error?.message).toContain("Description must be between 10 and 300 characters");

    const badCategory = await rpc(asBorrower, "create_listing", {
      p_name: "Valid name",
      p_category: "Weapons",
      p_condition: "good",
      p_description: "A perfectly fine description.",
    });
    expect(badCategory.error?.message).toContain("Invalid category");

    const badCondition = await rpc(asBorrower, "create_listing", {
      p_name: "Valid name",
      p_category: "Garden",
      p_condition: "pristine",
      p_description: "A perfectly fine description.",
    });
    expect(badCondition.error?.message).toContain("Invalid condition");

    const ok = await rpc<{ listing_id: string }>(asBorrower, "create_listing", {
      p_name: "  Padded spade  ",
      p_category: "Outdoor",
      p_condition: "well_used",
      p_description: "  Trimmed description, still valid.  ",
    });
    expect(ok.error).toBeNull();

    const stored = await pgQuery<{ name: string; description: string }>(
      "select name, description from public.listings where id = $1",
      [ok.data!.listing_id],
    );
    expect(stored[0]).toEqual({ name: "Padded spade", description: "Trimmed description, still valid." });

    const anon = await rpc(anonClient(), "create_listing", {
      p_name: "Anon tool",
      p_category: "Garden",
      p_condition: "good",
      p_description: "Anonymous inserts must not work.",
    });
    expect(anon.error?.message).toMatch(/permission denied|Not authenticated/);
  });

  it("lists only the caller's own listings, including unavailable and deleted rows", async () => {
    const mine = await createListing("Owner view spade");
    await rpc(userClient("admin"), "admin_soft_delete_listing", { p_listing_id: mine });

    const list = await rpc<Array<Record<string, unknown>>>(userClient("lender"), "list_my_listings");
    expect(list.error).toBeNull();
    const row = list.data!.find((entry) => entry.id === mine);
    expect(row).toBeTruthy();
    expect(row!.deleted_at).not.toBeNull();

    const others = await rpc<Array<Record<string, unknown>>>(userClient("borrower"), "list_my_listings");
    expect(others.data!.some((entry) => entry.id === mine)).toBe(false);
  });
});
