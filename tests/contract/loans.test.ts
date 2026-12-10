import { describe, expect, it, vi } from "vitest";
import { todayUtc, addUtcDays, validateLoanDates, loanRangesConflict, findConflictingRequests } from "@/lib/loan-dates";
import { loanCompletionMessage, RETURN_REQUESTED_MESSAGE } from "@/lib/loan-feedback";
import { mapLoanMutationResult, ContractDriftError } from "@/lib/loanViews";
import {
  LoanMutationError,
  requestLoanOnServer,
  transitionLoanOnServer,
} from "@/lib/server/loanMutations";
import { createFakeRpcClient } from "../helpers/supabaseFake";

const FUTURE_START = addUtcDays(todayUtc(), 30);
const FUTURE_END = addUtcDays(todayUtc(), 31);

// The pure date/conflict contracts are unchanged from the Convex
// implementation; the PostgreSQL RPCs re-validate the same rules server-side
// (covered by the database slice's live tests).

describe("LOAN-DATE pure contracts", () => {
  it("LOAN-DATE-02 rejects impossible dates through the real helper without rollover", () => {
    for (const value of ["2026-02-30", "2026-00-01", "2026-13-01", "2026-01-00", "2026-04-31"]) {
      expect(validateLoanDates(value, FUTURE_END), `Impossible date passed helper: ${value}`).toBe(
        "Enter real calendar dates in YYYY-MM-DD format.",
      );
    }
  });

  it("LOAN-DATE-09 validates against submission time rather than the initial-render day", () => {
    const now = new Date("2026-11-26T00:00:01.000Z");
    expect(validateLoanDates("2026-11-25", "2026-11-25", now)).toBe(
      "Start date cannot be before today (2026-11-26 UTC).",
    );
    expect(validateLoanDates("2026-11-26", "2026-11-26", now)).toBeNull();
  });

  it("LOAN-DATE-13/14 enforce the one-year start ceiling and 90-day span ceiling at their boundaries", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    const today = todayUtc(now);
    expect(validateLoanDates(addUtcDays(today, 366), addUtcDays(today, 367), now)).toBe(
      "Start date cannot be more than one year from today.",
    );
    expect(validateLoanDates(addUtcDays(today, 365), addUtcDays(today, 365), now)).toBeNull();
    expect(validateLoanDates(today, addUtcDays(today, 91), now)).toBe("Loan period cannot exceed 90 days.");
    expect(validateLoanDates(today, addUtcDays(today, 90), now)).toBeNull();
  });

  it("LOAN-DATE-11 evaluates conflict and handoff boundaries consistently", () => {
    const range = (startDate: string, endDate: string) => ({ startDate, endDate });
    expect(loanRangesConflict(range("2026-11-27", "2026-11-30"), range("2026-11-29", "2026-12-02"))).toBe(true);
    expect(loanRangesConflict(range("2026-11-27", "2026-11-30"), range("2026-11-30", "2026-12-02"))).toBe(false);
    expect(loanRangesConflict(range("2026-11-27", "2026-11-30"), range("2026-12-01", "2026-12-05"))).toBe(false);
    expect(loanRangesConflict(range("2026-11-27", "2026-11-27"), range("2026-11-27", "2026-11-27"))).toBe(true);
    expect(loanRangesConflict(range("2026-11-27", "2026-11-27"), range("2026-11-27", "2026-11-28"))).toBe(false);
    expect(loanRangesConflict(range("2026-11-27", "2026-11-27"), range("2026-11-26", "2026-11-27"))).toBe(false);
  });

  it("LOAN-DATE-12 counts conflicts only within the same listing and pending state", () => {
    const target = { id: "l1", listingId: "toolA", status: "requested", startDate: "2026-11-27", endDate: "2026-11-30" };
    const otherListing = { id: "l2", listingId: "toolB", status: "requested", startDate: "2026-11-28", endDate: "2026-12-01" };
    const sameListing = { id: "l3", listingId: "toolA", status: "requested", startDate: "2026-11-28", endDate: "2026-12-01" };
    const approvedSame = { id: "l4", listingId: "toolA", status: "approved", startDate: "2026-11-28", endDate: "2026-12-01" };

    expect(findConflictingRequests([otherListing], target), "Cross-listing request counted as conflict").toEqual([]);
    expect(findConflictingRequests([sameListing, approvedSame, target], target).map((loan) => loan.id)).toEqual(["l3"]);
  });
});

describe("LOAN-UI feedback contracts", () => {
  it("LOAN-UI-01 derives completion messages from the actual availability result", () => {
    expect(loanCompletionMessage("cancel", null)).toBe("Request cancelled. Listing availability was unchanged.");
    expect(loanCompletionMessage("cancel", true)).toBe("Loan cancelled. This tool is available on the public shelf again.");
    expect(loanCompletionMessage("return", true)).toBe("Return confirmed. This tool is available on the public shelf again.");
    expect(
      loanCompletionMessage("return", false),
      "Unavailable listing was falsely announced as public",
    ).toBe("Return confirmed. The listing was not returned to the public shelf.");
    expect(loanCompletionMessage("cancel", false)).toBe("Loan cancelled. The listing was not returned to the public shelf.");
    expect(
      RETURN_REQUESTED_MESSAGE,
      "Return-requested feedback must name the lender's confirmation step",
    ).toBe("Return requested. The lender can now confirm receipt.");
  });
});

function notificationFixture(overrides: Record<string, unknown> = {}) {
  return {
    event_id: "event-1",
    loan_id: "loan-1",
    type: "approved",
    listing_name: "Cordless drill",
    recipient_profile_id: "profile-bob",
    recipient_display_name: "Bob Example",
    message: "Your request to borrow \"Cordless drill\" was approved.",
    ...overrides,
  };
}

describe("LOAN-RPC mutation result mapping", () => {
  it("LOAN-RPC-01 maps snake_case mutation results to the canonical camelCase notification payload", () => {
    const mapped = mapLoanMutationResult({
      loan_id: "loan-1",
      event_id: "event-1",
      notification: notificationFixture(),
    });

    expect(mapped.loanId).toBe("loan-1");
    expect(mapped.eventId).toBe("event-1");
    expect(mapped.notifications).toEqual([{
      eventId: "event-1",
      loanId: "loan-1",
      type: "approved",
      listingName: "Cordless drill",
      recipientDisplayName: "Bob Example",
      message: "Your request to borrow \"Cordless drill\" was approved.",
    }]);
    expect(mapped.autoRejectedCount).toBeUndefined();
    expect(mapped.availabilityRestored).toBeUndefined();
  });

  it("LOAN-RPC-02 approval mapping includes every auto-rejection notification", () => {
    const mapped = mapLoanMutationResult({
      loan_id: "loan-1",
      event_id: "event-1",
      notification: notificationFixture(),
      auto_rejected_count: 2,
      auto_rejections: [
        { loan_id: "loan-2", event_id: "event-2", notification: notificationFixture({ event_id: "event-2", loan_id: "loan-2", type: "rejected" }) },
        { loan_id: "loan-3", event_id: "event-3", notification: notificationFixture({ event_id: "event-3", loan_id: "loan-3", type: "rejected" }) },
      ],
    });

    expect(mapped.autoRejectedCount).toBe(2);
    expect(mapped.notifications.map((n) => n.eventId)).toEqual(["event-1", "event-2", "event-3"]);
    expect(mapped.notifications[1].type).toBe("rejected");
  });

  it("LOAN-RPC-03 keeps availability_restored semantics: true, false, and JSON null for pending cancels", () => {
    const base = { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture() };
    expect(mapLoanMutationResult({ ...base, availability_restored: true }).availabilityRestored).toBe(true);
    expect(mapLoanMutationResult({ ...base, availability_restored: false }).availabilityRestored).toBe(false);
    expect(
      mapLoanMutationResult({ ...base, availability_restored: null }).availabilityRestored,
      "Pending-request cancel must surface null (availability untouched), not a boolean",
    ).toBeNull();
  });

  it("LOAN-RPC-04 fails loudly on contract drift instead of coercing malformed payloads", () => {
    expect(() => mapLoanMutationResult({ event_id: "event-1", notification: notificationFixture() }))
      .toThrow(ContractDriftError);
    expect(() => mapLoanMutationResult({
      loan_id: "loan-1",
      event_id: "event-1",
      notification: notificationFixture({ type: "exploded" }),
    })).toThrow(ContractDriftError);
    expect(() => mapLoanMutationResult({
      loan_id: "loan-1",
      event_id: "event-1",
      notification: notificationFixture(),
      auto_rejected_count: 1,
    })).toThrow(ContractDriftError);
  });
});

describe("LOAN-SRV server mutation pipeline", () => {
  it("LOAN-SRV-01 request calls request_loan with p_* args and dispatches the canonical payload", async () => {
    const client = createFakeRpcClient({
      request_loan: () => ({ data: { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture({ type: "requested" }) } }),
    });
    const dispatch = vi.fn(async (payload: { eventId: string }) => ({ ok: true as const, eventId: payload.eventId, deliveredTo: "http://n8n", status: 200 }));

    const outcome = await requestLoanOnServer(client as never, {
      listingId: "listing-1",
      startDate: FUTURE_START,
      endDate: FUTURE_END,
    }, { dispatch });

    expect(client.calls).toEqual([{
      fn: "request_loan",
      args: { p_listing_id: "listing-1", p_start_date: FUTURE_START, p_end_date: FUTURE_END },
    }]);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toEqual({
      eventId: "event-1",
      loanId: "loan-1",
      type: "requested",
      listingName: "Cordless drill",
      recipientDisplayName: "Bob Example",
      message: "Your request to borrow \"Cordless drill\" was approved.",
    });
    expect(outcome.result.loanId).toBe("loan-1");
  });

  it("LOAN-SRV-02 approve dispatches the approval AND every auto-rejection notification", async () => {
    const client = createFakeRpcClient({
      approve_loan: () => ({
        data: {
          loan_id: "loan-1",
          event_id: "event-1",
          notification: notificationFixture(),
          auto_rejected_count: 1,
          auto_rejections: [{
            loan_id: "loan-2",
            event_id: "event-2",
            notification: notificationFixture({ event_id: "event-2", loan_id: "loan-2", type: "rejected" }),
          }],
        },
      }),
    });
    const dispatch = vi.fn(async (payload: { eventId: string }) => ({ ok: true as const, eventId: payload.eventId, deliveredTo: "http://n8n", status: 200 }));

    const outcome = await transitionLoanOnServer(client as never, "loan-1", "approve", { dispatch });

    expect(client.calls).toEqual([{ fn: "approve_loan", args: { p_loan_id: "loan-1" } }]);
    expect(dispatch.mock.calls.map(([payload]) => (payload as { eventId: string }).eventId)).toEqual(["event-1", "event-2"]);
    expect(outcome.result.autoRejectedCount).toBe(1);
  });

  it("LOAN-SRV-03 every transition maps to its frozen RPC name", async () => {
    const expected = {
      approve: "approve_loan",
      reject: "reject_loan",
      cancel: "cancel_loan",
      requestReturn: "request_return",
      markReturned: "mark_returned",
      confirmReturned: "confirm_returned",
    } as const;
    for (const [action, rpcName] of Object.entries(expected)) {
      const client = createFakeRpcClient({
        [rpcName]: () => ({ data: { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture() } }),
      });
      const dispatch = vi.fn(async () => ({ ok: false as const, eventId: "event-1", error: "n8n offline" }));
      await transitionLoanOnServer(client as never, "loan-1", action as keyof typeof expected, { dispatch });
      expect(client.calls.map((call) => call.fn)).toEqual([rpcName]);
    }
  });

  it("LOAN-SRV-04 RPC rejections surface the database message verbatim with the 42501 -> 401 mapping", async () => {
    const client = createFakeRpcClient({
      approve_loan: () => ({ error: { message: "Only the listing owner can approve this loan", code: "42501" } }),
      cancel_loan: () => ({ error: { message: "Only a requested, approved, or return-requested loan can be cancelled" } }),
    });

    const authError = await transitionLoanOnServer(client as never, "loan-1", "approve").catch((e: unknown) => e);
    expect(authError).toBeInstanceOf(LoanMutationError);
    expect((authError as LoanMutationError).message).toBe("Only the listing owner can approve this loan");
    expect((authError as LoanMutationError).status).toBe(401);

    const stateError = await transitionLoanOnServer(client as never, "loan-1", "cancel").catch((e: unknown) => e);
    expect((stateError as LoanMutationError).message).toBe("Only a requested, approved, or return-requested loan can be cancelled");
    expect((stateError as LoanMutationError).status).toBe(400);
  });

  it("LOAN-SRV-05 dispatch failure never fails the committed business mutation", async () => {
    const client = createFakeRpcClient({
      cancel_loan: () => ({
        data: { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture({ type: "cancelled" }), availability_restored: true },
      }),
    });
    const dispatch = vi.fn(async () => ({ ok: false as const, eventId: "event-1", error: "n8n offline" }));

    const outcome = await transitionLoanOnServer(client as never, "loan-1", "cancel", { dispatch });

    expect(outcome.result.availabilityRestored).toBe(true);
    expect(outcome.dispatch).toEqual([{ ok: false, eventId: "event-1", error: "n8n offline" }]);
  });
});
