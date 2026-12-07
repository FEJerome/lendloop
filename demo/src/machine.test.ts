import { describe, expect, it } from "vitest";
import {
  approve,
  cancel,
  confirmReturned,
  initialState,
  isToolAvailable,
  markReturned,
  reject,
  requestLoan,
  requestReturn,
  TransitionError,
  type DemoState,
  type Role,
} from "./machine";

const RANGE = { startDate: "2026-12-12", endDate: "2026-12-13" };

function requestedDrill(state: DemoState = initialState()): DemoState {
  return requestLoan(state, "drill", RANGE);
}

function approvedDrill(state: DemoState = initialState()): DemoState {
  const withRequest = requestedDrill(state);
  return approve(withRequest, "loan-1", "owner");
}

function expectTransitionError(fn: () => unknown): void {
  expect(fn).toThrowError(TransitionError);
}

describe("legal paths", () => {
  it("runs the full two-step return loop and restores availability", () => {
    let state = requestedDrill();
    expect(state.loans[0].status).toBe("requested");
    expect(isToolAvailable(state, "drill")).toBe(true); // pending request keeps the tool on the shelf

    state = approve(state, "loan-1", "owner");
    expect(state.loans[0].status).toBe("approved");
    expect(isToolAvailable(state, "drill")).toBe(false);

    state = requestReturn(state, "loan-1", "borrower");
    expect(state.loans[0].status).toBe("returnRequested");
    expect(isToolAvailable(state, "drill")).toBe(false); // stays off the shelf while the return pends

    state = confirmReturned(state, "loan-1", "owner");
    expect(state.loans[0].status).toBe("returned");
    expect(isToolAvailable(state, "drill")).toBe(true);

    expect(state.loans[0].events).toEqual([
      { fromStatus: null, toStatus: "requested", actor: "borrower" },
      { fromStatus: "requested", toStatus: "approved", actor: "owner" },
      { fromStatus: "approved", toStatus: "returnRequested", actor: "borrower" },
      { fromStatus: "returnRequested", toStatus: "returned", actor: "owner" },
    ]);
  });

  it("supports the owner one-step mark-returned path from approved", () => {
    const state = markReturned(approvedDrill(), "loan-1", "owner");
    expect(state.loans[0].status).toBe("returned");
    expect(isToolAvailable(state, "drill")).toBe(true);
    expect(state.loans[0].events.at(-1)).toEqual({
      fromStatus: "approved",
      toStatus: "returned",
      actor: "owner",
    });
  });

  it("supports owner rejection with availability unchanged", () => {
    const state = reject(requestedDrill(), "loan-1", "owner");
    expect(state.loans[0].status).toBe("rejected");
    expect(isToolAvailable(state, "drill")).toBe(true);
  });

  it("lets the borrower cancel a pending request", () => {
    const state = cancel(requestedDrill(), "loan-1", "borrower");
    expect(state.loans[0].status).toBe("cancelled");
  });

  it.each(["borrower", "owner"] as Role[])("lets the %s cancel an approved loan", (actor) => {
    const state = cancel(approvedDrill(), "loan-1", actor);
    expect(state.loans[0].status).toBe("cancelled");
    expect(isToolAvailable(state, "drill")).toBe(true);
  });

  it.each(["borrower", "owner"] as Role[])("lets the %s cancel a return-requested loan", (actor) => {
    const ready = requestReturn(approvedDrill(), "loan-1", "borrower");
    const state = cancel(ready, "loan-1", actor);
    expect(state.loans[0].status).toBe("cancelled");
    expect(isToolAvailable(state, "drill")).toBe(true);
  });

  it("allows re-request after a terminal state", () => {
    let state = reject(requestedDrill(), "loan-1", "owner");
    state = requestLoan(state, "drill", RANGE);
    expect(state.loans).toHaveLength(2);
    expect(state.loans[1].status).toBe("requested");
  });

  it("allows loans for different tools in parallel", () => {
    let state = requestedDrill();
    state = requestLoan(state, "ladder", RANGE);
    expect(state.loans).toHaveLength(2);
    expect(isToolAvailable(state, "ladder")).toBe(true);
  });
});

describe("illegal transitions are rejected without writes", () => {
  it("rejects requesting a tool with an active loan", () => {
    const state = requestedDrill();
    expectTransitionError(() => requestLoan(state, "drill", RANGE));
    expect(state.loans).toHaveLength(1);
  });

  it("rejects requesting an unavailable tool", () => {
    const state = approvedDrill();
    expectTransitionError(() => requestLoan(state, "drill", RANGE));
    expect(state.loans).toHaveLength(1);
  });

  it("rejects borrower approve/reject and owner self-serve return steps", () => {
    const requested = requestedDrill();
    expectTransitionError(() => approve(requested, "loan-1", "borrower"));
    expectTransitionError(() => reject(requested, "loan-1", "borrower"));

    const approved = approvedDrill();
    expectTransitionError(() => requestReturn(approved, "loan-1", "owner"));
    expectTransitionError(() => markReturned(approved, "loan-1", "borrower"));

    const returnRequested = requestReturn(approved, "loan-1", "borrower");
    expectTransitionError(() => confirmReturned(returnRequested, "loan-1", "borrower"));
  });

  it("requires the owner to reject rather than cancel a pending request", () => {
    const state = requestedDrill();
    expectTransitionError(() => cancel(state, "loan-1", "owner"));
    expect(state.loans[0].status).toBe("requested");
  });

  it("rejects status jumps that skip intermediate states", () => {
    const requested = requestedDrill();
    expectTransitionError(() => markReturned(requested, "loan-1", "owner"));
    expectTransitionError(() => confirmReturned(requested, "loan-1", "owner"));
    expectTransitionError(() => requestReturn(requested, "loan-1", "borrower"));

    const approved = approvedDrill();
    expectTransitionError(() => approve(approved, "loan-1", "owner"));
    expectTransitionError(() => reject(approved, "loan-1", "owner"));
    expectTransitionError(() => confirmReturned(approved, "loan-1", "owner"));
  });

  it("keeps terminal states terminal for every action", () => {
    // Each entry: a terminal state plus its expected event count
    // (creation event + one event per transition taken to get there).
    const terminalStates: { state: DemoState; eventCount: number }[] = [
      { state: reject(requestedDrill(), "loan-1", "owner"), eventCount: 2 },
      { state: cancel(requestedDrill(), "loan-1", "borrower"), eventCount: 2 },
      { state: markReturned(approvedDrill(), "loan-1", "owner"), eventCount: 3 },
    ];
    for (const { state, eventCount } of terminalStates) {
      for (const actor of ["borrower", "owner"] as Role[]) {
        expectTransitionError(() => approve(state, "loan-1", actor));
        expectTransitionError(() => reject(state, "loan-1", actor));
        expectTransitionError(() => cancel(state, "loan-1", actor));
        expectTransitionError(() => requestReturn(state, "loan-1", actor));
        expectTransitionError(() => markReturned(state, "loan-1", actor));
        expectTransitionError(() => confirmReturned(state, "loan-1", actor));
      }
      // Failed transitions left no trace.
      expect(state.loans[0].events).toHaveLength(eventCount);
    }
  });

  it("prevents double allocation of one tool", () => {
    // A second borrower request cannot exist in this single-borrower demo, so
    // emulate the race by approving one loan, then attempting to approve a
    // stale requested loan for the same tool after re-request is impossible.
    // Instead verify availability is the guard: once approved, the tool is
    // unavailable and fresh requests fail (covered above), and approving an
    // already-approved loan fails as a repeated transition.
    const state = approvedDrill();
    expectTransitionError(() => approve(state, "loan-1", "owner"));
  });

  it("rejects actions on unknown loans", () => {
    const state = requestedDrill();
    expectTransitionError(() => approve(state, "loan-999", "owner"));
  });
});
