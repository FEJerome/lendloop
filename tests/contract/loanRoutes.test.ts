import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeRpcClient } from "../helpers/supabaseFake";

const { tryDispatchMock } = vi.hoisted(() => ({
  tryDispatchMock: vi.fn(async (payload: { eventId: string }) => ({
    ok: true as const,
    eventId: payload.eventId,
    deliveredTo: "http://127.0.0.1:5678/webhook/lendloop-notify",
    status: 200,
  })),
}));

vi.mock("@/lib/automation/dispatch", () => ({
  tryDispatchLoanNotification: tryDispatchMock,
}));

let activeClient: ReturnType<typeof createFakeRpcClient> = createFakeRpcClient({});

vi.mock("@/lib/supabase/server", () => ({
  createRouteHandlerClient: async () => activeClient,
}));

import { POST as requestLoanPost } from "../../src/app/api/loans/request/route";
import { POST as transitionPost } from "../../src/app/api/loans/[loanId]/transition/route";

function notificationFixture(overrides: Record<string, unknown> = {}) {
  return {
    event_id: "event-1",
    loan_id: "loan-1",
    type: "requested",
    listing_name: "Cordless drill",
    recipient_profile_id: "profile-alice",
    recipient_display_name: "Alice Example",
    message: "Bob Example requested to borrow \"Cordless drill\".",
    ...overrides,
  };
}

function post(url: string, body?: string) {
  return new Request(`http://localhost:3000${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

describe("LOAN-API request route", () => {
  beforeEach(() => {
    tryDispatchMock.mockClear();
    activeClient = createFakeRpcClient({
      request_loan: () => ({
        data: { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture() },
      }),
    });
  });

  it("LOAN-API-01 runs the user-scoped RPC and dispatches the committed notification", async () => {
    const response = await requestLoanPost(post("/api/loans/request", JSON.stringify({
      listingId: "listing-1",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
    })));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ loanId: "loan-1", notificationDelivered: true });
    expect(activeClient.calls).toEqual([{
      fn: "request_loan",
      args: { p_listing_id: "listing-1", p_start_date: "2026-12-20", p_end_date: "2026-12-21" },
    }]);
    // The browser never supplies the payload; the server maps the RPC result.
    expect(tryDispatchMock).toHaveBeenCalledTimes(1);
    expect(tryDispatchMock.mock.calls[0][0]).toEqual({
      eventId: "event-1",
      loanId: "loan-1",
      type: "requested",
      listingName: "Cordless drill",
      recipientDisplayName: "Alice Example",
      message: "Bob Example requested to borrow \"Cordless drill\".",
    });
  });

  it("LOAN-API-02 rejects malformed and incomplete bodies without touching the database", async () => {
    expect((await requestLoanPost(post("/api/loans/request", "not json"))).status).toBe(400);
    expect((await requestLoanPost(post("/api/loans/request", JSON.stringify({ listingId: "x" })))).status).toBe(400);
    expect(activeClient.calls, "Malformed requests must not reach the RPC").toEqual([]);
    expect(tryDispatchMock).not.toHaveBeenCalled();
  });

  it("LOAN-API-03 maps database rejections verbatim, 42501 to 401", async () => {
    activeClient = createFakeRpcClient({
      request_loan: () => ({ error: { message: "Not authenticated", code: "42501" } }),
    });
    const anonymous = await requestLoanPost(post("/api/loans/request", JSON.stringify({
      listingId: "l", startDate: "2026-12-20", endDate: "2026-12-21",
    })));
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: "Not authenticated" });

    activeClient = createFakeRpcClient({
      request_loan: () => ({ error: { message: "You cannot request your own listing" } }),
    });
    const selfRequest = await requestLoanPost(post("/api/loans/request", JSON.stringify({
      listingId: "l", startDate: "2026-12-20", endDate: "2026-12-21",
    })));
    expect(selfRequest.status).toBe(400);
    expect(await selfRequest.json()).toEqual({ error: "You cannot request your own listing" });
    expect(tryDispatchMock, "A rejected mutation must not dispatch notifications").not.toHaveBeenCalled();
  });
});

describe("LOAN-API transition route", () => {
  beforeEach(() => {
    tryDispatchMock.mockClear();
  });

  function context(loanId: string) {
    return { params: Promise.resolve({ loanId }) };
  }

  it("LOAN-API-04 approve returns autoRejectedCount and dispatches approval + auto-rejections", async () => {
    activeClient = createFakeRpcClient({
      approve_loan: () => ({
        data: {
          loan_id: "loan-1",
          event_id: "event-1",
          notification: notificationFixture({ type: "approved" }),
          auto_rejected_count: 2,
          auto_rejections: [
            { loan_id: "loan-2", event_id: "event-2", notification: notificationFixture({ event_id: "event-2", loan_id: "loan-2", type: "rejected" }) },
            { loan_id: "loan-3", event_id: "event-3", notification: notificationFixture({ event_id: "event-3", loan_id: "loan-3", type: "rejected" }) },
          ],
        },
      }),
    });

    const response = await transitionPost(
      post("/api/loans/loan-1/transition", JSON.stringify({ action: "approve" })),
      context("loan-1"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      loanId: "loan-1",
      notificationDelivered: true,
      autoRejectedCount: 2,
    });
    expect(activeClient.calls).toEqual([{ fn: "approve_loan", args: { p_loan_id: "loan-1" } }]);
    expect(tryDispatchMock.mock.calls.map(([payload]) => (payload as { eventId: string }).eventId))
      .toEqual(["event-1", "event-2", "event-3"]);
  });

  it("LOAN-API-05 cancel surfaces availabilityRestored including the JSON-null pending case", async () => {
    activeClient = createFakeRpcClient({
      cancel_loan: () => ({
        data: { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture({ type: "cancelled" }), availability_restored: null },
      }),
    });

    const response = await transitionPost(
      post("/api/loans/loan-1/transition", JSON.stringify({ action: "cancel" })),
      context("loan-1"),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect("availabilityRestored" in body, "Pending cancel must report availabilityRestored: null").toBe(true);
    expect(body.availabilityRestored).toBeNull();
  });

  it("LOAN-API-06 rejects unknown actions without touching the database", async () => {
    activeClient = createFakeRpcClient({});
    const response = await transitionPost(
      post("/api/loans/loan-1/transition", JSON.stringify({ action: "explode" })),
      context("loan-1"),
    );
    expect(response.status).toBe(400);
    expect(activeClient.calls).toEqual([]);
  });

  it("LOAN-API-07 never forwards a browser-supplied notification payload", async () => {
    activeClient = createFakeRpcClient({
      reject_loan: () => ({
        data: { loan_id: "loan-1", event_id: "event-1", notification: notificationFixture({ type: "rejected" }) },
      }),
    });

    const response = await transitionPost(
      post("/api/loans/loan-1/transition", JSON.stringify({
        action: "reject",
        notification: {
          eventId: "forged", loanId: "loan-1", type: "approved",
          listingName: "Forged", recipientDisplayName: "Forged", message: "forged",
        },
      })),
      context("loan-1"),
    );

    expect(response.status).toBe(200);
    expect(
      tryDispatchMock.mock.calls.map(([payload]) => (payload as { eventId: string }).eventId),
      "The forged browser payload must be ignored; only the committed RPC result is dispatched",
    ).toEqual(["event-1"]);
  });
});
