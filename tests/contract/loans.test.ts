import { describe, expect, it } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { todayUtc, addUtcDays, validateLoanDates, loanRangesConflict, findConflictingRequests } from "../../convex/lib/loanDates";
import { loanCompletionMessage, RETURN_REQUESTED_MESSAGE } from "../../src/lib/loan-feedback";
import { createTest, identities } from "../helpers/convex";

const charlie = { subject: "test-charlie", name: "Charlie Example" } as const;
const dana = { subject: "test-dana", name: "Dana Example" } as const;
const noProfile = { subject: "test-no-profile", name: "No Profile" } as const;
// Relative windows keep every fixture legal under the one-year start ceiling.
const FUTURE_START = addUtcDays(todayUtc(), 30);
const FUTURE_END = addUtcDays(todayUtc(), 31);

const actors = {
  borrower: identities.bob,
  lender: identities.alice,
  thirdParty: charlie,
  admin: identities.admin,
} as const;

type TestContext = ReturnType<typeof createTest>;
type Actor = keyof typeof actors;
type LoanAction =
  | "approve"
  | "reject"
  | "cancel"
  | "requestReturn"
  | "markReturned"
  | "confirmReturned";
type LoanStatus = "requested" | "approved" | "returnRequested" | "rejected" | "cancelled" | "returned";
const allActions = [
  "approve",
  "reject",
  "cancel",
  "requestReturn",
  "markReturned",
  "confirmReturned",
] as const;

async function expectRejection(
  promise: Promise<unknown>,
  expectedMessage: string,
  assertionMessage: string,
) {
  let error: unknown;
  try {
    await promise;
  } catch (cause) {
    error = cause;
  }
  expect(error, assertionMessage).toBeDefined();
  expect(error).toMatchObject({ message: expect.stringContaining(expectedMessage) });
}

async function seedUsers(t: TestContext) {
  return await t.run(async (ctx) => {
    const insert = (clerkUserId: string, displayName: string, role: "admin" | "user" = "user") =>
      ctx.db.insert("users", { clerkUserId, role, trustedLender: false, displayName, createdAt: 1 });
    return {
      alice: await insert(identities.alice.subject, identities.alice.name),
      bob: await insert(identities.bob.subject, identities.bob.name),
      charlie: await insert(charlie.subject, charlie.name),
      dana: await insert(dana.subject, dana.name),
      admin: await insert(identities.admin.subject, identities.admin.name, "admin"),
    };
  });
}

async function seedListing(
  t: TestContext,
  ownerId: Id<"users">,
  overrides: Partial<{
    name: string;
    status: "available" | "unavailable";
    deletedAt: number;
    createdAt: number;
  }> = {},
) {
  return await t.run(async (ctx) => ctx.db.insert("listings", {
    ownerId,
    name: "Cordless drill",
    category: "DIY & repair",
    condition: "good",
    description: "A tested drill with two batteries.",
    status: "available",
    createdAt: 1,
    ...overrides,
  }));
}

async function requestLoan(
  t: TestContext,
  listingId: Id<"listings">,
  borrower: { subject: string; name: string } = identities.bob,
  startDate = FUTURE_START,
  endDate = FUTURE_END,
) {
  return await t.withIdentity(borrower).mutation(api.loans.request, {
    listingId,
    startDate,
    endDate,
  });
}

async function approveLoan(t: TestContext, loanId: Id<"loans">) {
  return await t.withIdentity(identities.alice).mutation(api.loans.approve, { loanId });
}

async function performAction(
  t: TestContext,
  action: LoanAction,
  loanId: Id<"loans">,
  identity: { subject: string; name: string },
) {
  return await t.withIdentity(identity).mutation(api.loans[action], { loanId });
}

async function eventsFor(t: TestContext, loanId: Id<"loans">) {
  return await t.run(async (ctx) => ctx.db
    .query("loanEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .collect());
}

async function loanById(t: TestContext, loanId: Id<"loans">) {
  return await t.run(async (ctx) => ctx.db.get(loanId));
}

async function listingById(t: TestContext, listingId: Id<"listings">) {
  return await t.run(async (ctx) => ctx.db.get(listingId));
}

async function stateSnapshot(t: TestContext, loanId: Id<"loans">, listingId: Id<"listings">) {
  return {
    loan: await loanById(t, loanId),
    listing: await listingById(t, listingId),
    events: await eventsFor(t, loanId),
  };
}

async function expectFailedActionUnchanged(
  t: TestContext,
  action: LoanAction,
  loanId: Id<"loans">,
  listingId: Id<"listings">,
  identity: { subject: string; name: string },
  expectedMessage: string,
  assertionMessage: string,
) {
  const before = await stateSnapshot(t, loanId, listingId);
  await expectRejection(performAction(t, action, loanId, identity), expectedMessage, assertionMessage);
  expect(await stateSnapshot(t, loanId, listingId), `${assertionMessage}: partial writes detected`).toEqual(before);
}

async function expectNoLoanWrites(t: TestContext, assertionMessage: string) {
  const state = await t.run(async (ctx) => ({
    loans: await ctx.db.query("loans").collect(),
    events: await ctx.db.query("loanEvents").collect(),
  }));
  expect(state.loans, `${assertionMessage}: loan write detected`).toEqual([]);
  expect(state.events, `${assertionMessage}: event write detected`).toEqual([]);
}

async function seedLoanAtStatus(t: TestContext, status: LoanStatus) {
  const users = await seedUsers(t);
  const listingId = await seedListing(t, users.alice);
  const loanId = await requestLoan(t, listingId);
  if (status === "approved" || status === "returnRequested" || status === "returned") {
    await approveLoan(t, loanId);
  }
  if (status === "returnRequested" || status === "returned") {
    await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId });
  }
  if (status === "returned") {
    await t.withIdentity(identities.alice).mutation(api.loans.confirmReturned, { loanId });
  }
  if (status === "rejected") {
    await t.withIdentity(identities.alice).mutation(api.loans.reject, { loanId });
  }
  if (status === "cancelled") {
    await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId });
  }
  return { users, listingId, loanId };
}

function expectedActionError(status: LoanStatus, actor: Actor, action: LoanAction): string {
  if (action === "approve") {
    return actor === "lender" && status !== "requested"
      ? "Only a requested loan can be approved"
      : "Only the listing owner can approve this loan";
  }
  if (action === "reject") {
    return actor === "lender" && status !== "requested"
      ? "Only a requested loan can be rejected"
      : "Only the listing owner can reject this loan";
  }
  if (action === "cancel") {
    if (status === "requested") return "Only the borrower can cancel a pending loan";
    if (status === "approved") return "Only a loan participant can cancel an approved loan";
    if (status === "returnRequested") return "Only a loan participant can cancel a return-requested loan";
    return "Only a requested, approved, or return-requested loan can be cancelled";
  }
  if (action === "requestReturn") {
    return actor === "borrower"
      ? "Only an approved loan can be requested for return"
      : "Only the borrower can request a return";
  }
  if (action === "markReturned") {
    return actor === "lender"
      ? "Only an approved loan can be marked returned"
      : "Only the lender can mark this loan returned";
  }
  return actor === "lender"
    ? "Only a return-requested loan can be confirmed"
    : "Only the lender can confirm this return";
}

function isLegalAction(status: LoanStatus, actor: Actor, action: LoanAction): boolean {
  if (status === "requested") {
    return (actor === "lender" && (action === "approve" || action === "reject"))
      || (actor === "borrower" && action === "cancel");
  }
  if (status === "approved") {
    return (actor === "borrower" && action === "requestReturn")
      || (actor === "lender" && action === "markReturned")
      || (actor === "borrower" || actor === "lender") && action === "cancel";
  }
  if (status === "returnRequested") {
    return (actor === "lender" && action === "confirmReturned")
      || (actor === "borrower" || actor === "lender") && action === "cancel";
  }
  return false;
}

async function insertApprovedOccupant(
  t: TestContext,
  listingId: Id<"listings">,
  users: Awaited<ReturnType<typeof seedUsers>>,
) {
  return await t.run(async (ctx) => ctx.db.insert("loans", {
    listingId,
    borrowerId: users.charlie,
    lenderId: users.alice,
    startDate: FUTURE_START,
    endDate: FUTURE_END,
    status: "approved",
    createdAt: 2,
    decidedAt: 2,
  }));
}

describe("LOAN-REQ and date contracts", () => {
  it("LOAN-REQ-01 assigns server-derived participants and one creation event", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);

    const loanId = await requestLoan(t, listingId);

    expect(await loanById(t, loanId)).toMatchObject({
      listingId,
      borrowerId: users.bob,
      lenderId: users.alice,
      startDate: FUTURE_START,
      endDate: FUTURE_END,
      status: "requested",
    });
    const events = await eventsFor(t, loanId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: users.bob, toStatus: "requested" });
    expect((await t.withIdentity(identities.bob).query(api.loans.listBorrowing, {})).map((loan) => loan._id)).toEqual([loanId]);
    expect((await t.withIdentity(identities.alice).query(api.loans.listIncoming, {})).map((loan) => loan._id)).toEqual([loanId]);
  });

  it("LOAN-REQ-02 returns exact participant view and public listing field whitelists", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    await requestLoan(t, listingId);

    const borrowing = await t.withIdentity(identities.bob).query(api.loans.listBorrowing, {});
    const incoming = await t.withIdentity(identities.alice).query(api.loans.listIncoming, {});
    const expectedLoanKeys = ["_id", "counterpartyName", "endDate", "listing", "listingId", "startDate", "status"];
    const expectedListingKeys = ["_id", "category", "condition", "description", "name", "status"];

    for (const view of [borrowing[0], incoming[0]]) {
      expect(Object.keys(view).sort(), "Participant response fields drifted").toEqual(expectedLoanKeys);
      expect(Object.keys(view.listing ?? {}).sort(), "Related listing fields drifted").toEqual(expectedListingKeys);
    }
    expect(borrowing[0].counterpartyName).toBe(identities.alice.name);
    expect(incoming[0].counterpartyName).toBe(identities.bob.name);
  });

  it("LOAN-REQ-04 blocks duplicate active requests per borrower and allows re-request after terminal states", async () => {
    const snapshot = async (t: TestContext) => await t.run(async (ctx) => ({
      loans: await ctx.db.query("loans").collect(),
      events: await ctx.db.query("loanEvents").collect(),
    }));

    for (const status of ["requested", "approved", "returnRequested"] as const) {
      const t = createTest();
      const { listingId } = await seedLoanAtStatus(t, status);
      const before = await snapshot(t);
      await expectRejection(
        requestLoan(t, listingId),
        "active request or loan",
        `Duplicate active request accepted after ${status}`,
      );
      expect(await snapshot(t), `Duplicate ${status} request wrote loans or events`).toEqual(before);
    }

    for (const status of ["cancelled", "rejected", "returned"] as const) {
      const t = createTest();
      const { listingId } = await seedLoanAtStatus(t, status);
      await expect(requestLoan(t, listingId), `Re-request after ${status} was rejected`).resolves.toBeDefined();
    }

    const t = createTest();
    const { listingId } = await seedLoanAtStatus(t, "requested");
    await expect(requestLoan(t, listingId, charlie), "A different borrower was blocked by the duplicate guard").resolves.toBeDefined();
  });

  it("LOAN-REQ-03 rejects unavailable and soft-deleted listings without writes", async () => {
    for (const overrides of [{ status: "unavailable" as const }, { deletedAt: 0 }]) {
      const t = createTest();
      const users = await seedUsers(t);
      const listingId = await seedListing(t, users.alice, overrides);
      const label = `Request accepted for ${JSON.stringify(overrides)} listing`;

      await expectRejection(requestLoan(t, listingId), "Listing is not available for a new loan request", label);
      expect(await listingById(t, listingId)).toMatchObject(overrides);
      await expectNoLoanWrites(t, label);
    }
  });

  it("LOAN-DATE-01 rejects every missing and malformed calendar component without writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const invalidRanges = [
      ["", FUTURE_END],
      [FUTURE_START, ""],
      ["01/01/2999", FUTURE_END],
      ["2999-02-30", "2999-03-01"],
      ["2999-00-01", FUTURE_END],
      ["2999-13-01", FUTURE_END],
      ["2999-01-00", FUTURE_END],
      ["2999-04-31", FUTURE_END],
      ["2999-01-0a", FUTURE_END],
      ["2999-01-01T00:00:00Z", FUTURE_END],
      [FUTURE_START, "2999-02-30"],
      [FUTURE_START, "2999-11-31"],
    ];

    for (const [startDate, endDate] of invalidRanges) {
      const label = `Invalid date range was accepted: ${startDate} → ${endDate}`;
      await expectRejection(requestLoan(t, listingId, identities.bob, startDate, endDate), "real calendar dates", label);
      await expectNoLoanWrites(t, label);
    }
  });

  it("LOAN-DATE-02 rejects impossible dates through the real helper without rollover", () => {
    for (const value of ["2026-02-30", "2026-00-01", "2026-13-01", "2026-01-00", "2026-04-31"]) {
      expect(validateLoanDates(value, FUTURE_END), `Impossible date passed helper: ${value}`).toBe(
        "Enter real calendar dates in YYYY-MM-DD format.",
      );
    }
  });

  it("LOAN-DATE-03 rejects a past start through the direct mutation without writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);

    await expectRejection(
      requestLoan(t, listingId, identities.bob, "2000-01-01", "2000-01-02"),
      "Start date cannot be before today",
      "Past start date was accepted",
    );
    await expectNoLoanWrites(t, "Past start date was accepted");
  });

  it("LOAN-DATE-04 rejects end before start even when both are future without writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);

    await expectRejection(requestLoan(t, listingId, identities.bob, FUTURE_END, FUTURE_START), "End date must be on or after the start date", "Reversed future range was accepted");
    await expectNoLoanWrites(t, "Reversed future range was accepted");
  });

  it("LOAN-DATE-05 accepts a single-day loan", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);

    const loanId = await requestLoan(t, listingId, identities.bob, FUTURE_START, FUTURE_START);
    expect(await loanById(t, loanId)).toMatchObject({ startDate: FUTURE_START, endDate: FUTURE_START });
  });

  it("LOAN-DATE-06 accepts the current UTC day", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const today = todayUtc();

    const loanId = await requestLoan(t, listingId, identities.bob, today, today);
    expect(await loanById(t, loanId)).toMatchObject({ startDate: today, endDate: today });
  });

  it("LOAN-DATE-07 accepts a valid future range", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);

    await expect(requestLoan(t, listingId)).resolves.toEqual(expect.anything());
  });

  it("LOAN-DATE-09 validates against submission time rather than the initial-render day", () => {
    const now = new Date("2026-11-26T00:00:01.000Z");
    expect(validateLoanDates("2026-11-25", "2026-11-25", now)).toBe(
      "Start date cannot be before today (2026-11-26 UTC).",
    );
    expect(validateLoanDates("2026-11-26", "2026-11-26", now)).toBeNull();
  });

  it("LOAN-DATE-13 rejects starts beyond one year without writes and accepts the boundary", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const today = todayUtc();

    await expectRejection(
      requestLoan(t, listingId, identities.bob, addUtcDays(today, 366), addUtcDays(today, 367)),
      "Start date cannot be more than one year from today.",
      "Start beyond one year was accepted",
    );
    await expectNoLoanWrites(t, "Start beyond one year was accepted");
    await expectRejection(
      requestLoan(t, listingId, identities.bob, addUtcDays(today, 800), addUtcDays(today, 801)),
      "Start date cannot be more than one year from today.",
      "Absurd far-future start was accepted",
    );
    await expectNoLoanWrites(t, "Absurd far-future start was accepted");

    const boundaryId = await requestLoan(t, listingId, identities.bob, addUtcDays(today, 365), addUtcDays(today, 365));
    expect(await loanById(t, boundaryId)).toMatchObject({ startDate: addUtcDays(today, 365) });
  });

  it("LOAN-DATE-14 rejects spans over 90 days without writes and accepts exactly 90", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const today = todayUtc();

    await expectRejection(
      requestLoan(t, listingId, identities.bob, today, addUtcDays(today, 91)),
      "Loan period cannot exceed 90 days.",
      "91-day loan was accepted",
    );
    await expectNoLoanWrites(t, "91-day loan was accepted");

    const id = await requestLoan(t, listingId, identities.bob, today, addUtcDays(today, 90));
    expect(await loanById(t, id)).toMatchObject({ endDate: addUtcDays(today, 90) });
  });
});

describe("LOAN-AUTH authorization contracts", () => {
  it("LOAN-AUTH-01 rejects anonymous protected calls", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);

    await expectRejection(t.query(api.loans.listBorrowing, {}), "Not authenticated", "Anonymous borrowing query succeeded");
    await expectRejection(t.query(api.loans.listIncoming, {}), "Not authenticated", "Anonymous incoming query succeeded");
    await expectRejection(t.mutation(api.loans.request, { listingId, startDate: FUTURE_START, endDate: FUTURE_END }), "Not authenticated", "Anonymous request succeeded");
    for (const action of allActions) {
      await expectRejection(t.mutation(api.loans[action], { loanId }), "Not authenticated", `Anonymous ${action} succeeded`);
    }
  });

  it("LOAN-AUTH-02 rejects uninitialized callers on every query and transition without writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const requestedListing = await seedListing(t, users.alice, { name: "Requested" });
    const approvedListing = await seedListing(t, users.alice, { name: "Approved" });
    const returnRequestedListing = await seedListing(t, users.alice, { name: "Return requested" });
    const requestedLoan = await requestLoan(t, requestedListing);
    const approvedLoan = await requestLoan(t, approvedListing);
    const returnRequestedLoan = await requestLoan(t, returnRequestedListing);
    await approveLoan(t, approvedLoan);
    await approveLoan(t, returnRequestedLoan);
    await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId: returnRequestedLoan });

    await expectRejection(t.withIdentity(noProfile).query(api.loans.listBorrowing, {}), "User profile is not initialized", "Uninitialized borrowing query succeeded");
    await expectRejection(t.withIdentity(noProfile).query(api.loans.listIncoming, {}), "User profile is not initialized", "Uninitialized incoming query succeeded");
    await expectRejection(requestLoan(t, requestedListing, noProfile), "User profile is not initialized", "Uninitialized request succeeded");
    for (const [loanId, listingId, state] of [
      [requestedLoan, requestedListing, "requested"],
      [approvedLoan, approvedListing, "approved"],
      [returnRequestedLoan, returnRequestedListing, "returnRequested"],
    ] as const) {
      for (const action of allActions) {
        await expectFailedActionUnchanged(t, action, loanId, listingId, noProfile, "User profile is not initialized", `Uninitialized ${action} succeeded on ${state}`);
      }
    }
  });

  it("LOAN-AUTH-03 rejects self-requests and non-lender decisions", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);

    await expectRejection(requestLoan(t, listingId, identities.alice), "You cannot request your own listing", "Self-request was accepted without the ownership guard");
    const loanId = await requestLoan(t, listingId);
    for (const actor of ["borrower", "thirdParty", "admin"] as const) {
      for (const action of ["approve", "reject"] as const) {
        await expectFailedActionUnchanged(t, action, loanId, listingId, actors[actor], expectedActionError("requested", actor, action), `${actor} ${action} was accepted`);
      }
    }
  });

  it("LOAN-AUTH-04 excludes third parties and does not elevate admin participants", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);
    await approveLoan(t, loanId);

    expect(await t.withIdentity(charlie).query(api.loans.listBorrowing, {})).toEqual([]);
    expect(await t.withIdentity(charlie).query(api.loans.listIncoming, {})).toEqual([]);
    for (const actor of ["thirdParty", "admin"] as const) {
      for (const action of allActions) {
        await expectFailedActionUnchanged(t, action, loanId, listingId, actors[actor], expectedActionError("approved", actor, action), `${actor} ${action} was accepted on approved loan`);
      }
    }
    expect(users.admin).toBeDefined();
  });

  it("LOAN-AUTH-05 rejects borrower one-step return and borrower return confirmation", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const approvedListingId = await seedListing(t, users.alice, { name: "Borrower one-step" });
    const approvedLoanId = await requestLoan(t, approvedListingId);
    await approveLoan(t, approvedLoanId);
    await expectFailedActionUnchanged(
      t,
      "markReturned",
      approvedLoanId,
      approvedListingId,
      identities.bob,
      "Only the lender can mark this loan returned",
      "borrower markReturned was accepted",
    );

    const returnRequestedListingId = await seedListing(t, users.alice, { name: "Borrower confirm" });
    const returnRequestedLoanId = await requestLoan(t, returnRequestedListingId);
    await approveLoan(t, returnRequestedLoanId);
    await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId: returnRequestedLoanId });
    await expectFailedActionUnchanged(
      t,
      "confirmReturned",
      returnRequestedLoanId,
      returnRequestedListingId,
      identities.bob,
      "Only the lender can confirm this return",
      "borrower confirmReturned was accepted",
    );
  });
});

describe("LOAN-STATE transition contracts", () => {
  it("LOAN-STATE-01 supports lender rejection and borrower pending cancellation with exact audit events", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const rejectedListing = await seedListing(t, users.alice, { name: "Reject me" });
    const cancelledListing = await seedListing(t, users.alice, { name: "Cancel me" });
    const rejectedLoan = await requestLoan(t, rejectedListing);
    const cancelledLoan = await requestLoan(t, cancelledListing);

    await t.withIdentity(identities.alice).mutation(api.loans.reject, { loanId: rejectedLoan });
    const pendingCancelResult = await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId: cancelledLoan });

    expect(await loanById(t, rejectedLoan)).toMatchObject({ status: "rejected" });
    expect(await loanById(t, cancelledLoan)).toMatchObject({ status: "cancelled" });
    expect(pendingCancelResult.availabilityRestored).toBeNull();
    expect(await eventsFor(t, rejectedLoan)).toHaveLength(2);
    expect((await eventsFor(t, rejectedLoan))[1]).toMatchObject({ actorId: users.alice, fromStatus: "requested", toStatus: "rejected" });
    expect(await eventsFor(t, cancelledLoan)).toHaveLength(2);
    expect((await eventsFor(t, cancelledLoan))[1]).toMatchObject({ actorId: users.bob, fromStatus: "requested", toStatus: "cancelled" });
  });

  it("LOAN-STATE-02 enforces the complete requested, approved, and return-requested actor/action matrix without partial writes", async () => {
    for (const status of ["requested", "approved", "returnRequested"] as const) {
      const t = createTest();
      const { listingId, loanId } = await seedLoanAtStatus(t, status);

      for (const actor of Object.keys(actors) as Actor[]) {
        for (const action of allActions) {
          if (isLegalAction(status, actor, action)) continue;
          await expectFailedActionUnchanged(
            t,
            action,
            loanId,
            listingId,
            actors[actor],
            expectedActionError(status, actor, action),
            `Illegal ${status}/${actor}/${action} transition was accepted`,
          );
        }
      }
    }
  });

  it("LOAN-STATE-03 separates pending cancellation from approved participant cancellation", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const pendingListing = await seedListing(t, users.alice, { name: "Pending" });
    const pendingLoan = await requestLoan(t, pendingListing);
    await expectFailedActionUnchanged(t, "cancel", pendingLoan, pendingListing, identities.alice, "Only the borrower can cancel a pending loan", "Lender cancelled a pending loan");

    const borrowerListing = await seedListing(t, users.alice, { name: "Borrower cancel" });
    const lenderListing = await seedListing(t, users.alice, { name: "Lender cancel" });
    const borrowerLoan = await requestLoan(t, borrowerListing);
    const lenderLoan = await requestLoan(t, lenderListing);
    await approveLoan(t, borrowerLoan);
    await approveLoan(t, lenderLoan);
    await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId: borrowerLoan });
    await t.withIdentity(identities.alice).mutation(api.loans.cancel, { loanId: lenderLoan });

    expect(await loanById(t, borrowerLoan)).toMatchObject({ status: "cancelled" });
    expect(await loanById(t, lenderLoan)).toMatchObject({ status: "cancelled" });
  });

  it("LOAN-STATE-04 keeps every terminal state closed to every actor/action without writes", async () => {
    for (const status of ["rejected", "cancelled", "returned"] as const) {
      const t = createTest();
      const { listingId, loanId } = await seedLoanAtStatus(t, status);

      for (const actor of Object.keys(actors) as Actor[]) {
        for (const action of allActions) {
          await expectFailedActionUnchanged(
            t,
            action,
            loanId,
            listingId,
            actors[actor],
            expectedActionError(status, actor, action),
            `Terminal ${status}/${actor}/${action} transition was accepted`,
          );
        }
      }
    }
  });

  it("LOAN-STATE-05 records borrower return requests and lender confirmations as exact two-step events", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);
    await approveLoan(t, loanId);

    const requestReturnResult = await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId });
    expect(requestReturnResult).toBe(loanId);
    expect(await loanById(t, loanId)).toMatchObject({ status: "returnRequested" });
    expect(await listingById(t, listingId)).toMatchObject({ status: "unavailable" });
    const requestEvents = await eventsFor(t, loanId);
    expect(requestEvents).toHaveLength(3);
    expect(requestEvents[2]).toMatchObject({ actorId: users.bob, fromStatus: "approved", toStatus: "returnRequested" });

    const confirmResult = await t.withIdentity(identities.alice).mutation(api.loans.confirmReturned, { loanId });
    expect(confirmResult).toMatchObject({ loanId, availabilityRestored: true });
    expect(await loanById(t, loanId)).toMatchObject({ status: "returned", returnedAt: expect.any(Number) });
    const events = await eventsFor(t, loanId);
    expect(events).toHaveLength(4);
    expect(events[3]).toMatchObject({ actorId: users.alice, fromStatus: "returnRequested", toStatus: "returned" });
  });

  it("LOAN-STATE-06 lets either participant cancel a return-requested loan with availability restored", async () => {
    for (const [actor, identity] of [["borrower", identities.bob], ["lender", identities.alice]] as const) {
      const t = createTest();
      const users = await seedUsers(t);
      const listingId = await seedListing(t, users.alice);
      const loanId = await requestLoan(t, listingId);
      await approveLoan(t, loanId);
      await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId });

      const result = await t.withIdentity(identity).mutation(api.loans.cancel, { loanId });
      expect(result).toMatchObject({ loanId, availabilityRestored: true });
      expect(await loanById(t, loanId)).toMatchObject({ status: "cancelled" });
      expect(await listingById(t, listingId)).toMatchObject({ status: "available" });
      const events = await eventsFor(t, loanId);
      expect(events).toHaveLength(4);
      expect(events[3]).toMatchObject({
        actorId: actor === "borrower" ? users.bob : users.alice,
        fromStatus: "returnRequested",
        toStatus: "cancelled",
      });
    }
  });
});

describe("LOAN-TXN availability and audit contracts", () => {
  it("LOAN-TXN-01 approves loan, listing, and audit event atomically", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);

    await approveLoan(t, loanId);

    expect(await loanById(t, loanId)).toMatchObject({ status: "approved", decidedAt: expect.any(Number) });
    expect(await listingById(t, listingId)).toMatchObject({ status: "unavailable" });
    const events = await eventsFor(t, loanId);
    expect(events, "Approval did not write exactly one audit event").toHaveLength(2);
    expect(events[1]).toMatchObject({ actorId: users.alice, fromStatus: "requested", toStatus: "approved" });
  });

  it("LOAN-DATE-12 counts conflicts only within the same listing and pending state", () => {
    const target = { _id: "l1", listingId: "toolA", status: "requested", startDate: "2026-11-27", endDate: "2026-11-30" };
    const otherListing = { _id: "l2", listingId: "toolB", status: "requested", startDate: "2026-11-28", endDate: "2026-12-01" };
    const sameListing = { _id: "l3", listingId: "toolA", status: "requested", startDate: "2026-11-28", endDate: "2026-12-01" };
    const approvedSame = { _id: "l4", listingId: "toolA", status: "approved", startDate: "2026-11-28", endDate: "2026-12-01" };

    expect(findConflictingRequests([otherListing], target), "Cross-listing request counted as conflict").toEqual([]);
    expect(findConflictingRequests([sameListing, approvedSame, target], target).map((loan) => loan._id)).toEqual(["l3"]);
  });

  it("LOAN-TXN-02 keeps non-conflicting pending requests and prevents double allocation", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const firstLoan = await requestLoan(t, listingId);
    const secondLoan = await requestLoan(t, listingId, charlie, addUtcDays(FUTURE_START, 2), addUtcDays(FUTURE_START, 3));
    const approval = await approveLoan(t, firstLoan);

    expect(approval.autoRejectedCount).toBe(0);
    expect(await loanById(t, secondLoan)).toMatchObject({ status: "requested" });
    await expectFailedActionUnchanged(t, "approve", secondLoan, listingId, identities.alice, "Listing is no longer available for approval", "Second approval allocated an unavailable listing");
    expect(await loanById(t, firstLoan)).toMatchObject({ status: "approved" });
  });

  it("LOAN-TXN-10 auto-rejects true conflicts with audit events but exempts handoffs", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const approvedLoan = await requestLoan(t, listingId, identities.bob, FUTURE_START, addUtcDays(FUTURE_START, 2));
    const conflictingLoan = await requestLoan(t, listingId, charlie, addUtcDays(FUTURE_START, 1), addUtcDays(FUTURE_START, 3));
    const secondConflict = await requestLoan(t, listingId, dana, FUTURE_START, addUtcDays(FUTURE_START, 1));
    const handoffLoan = await requestLoan(t, listingId, identities.admin, addUtcDays(FUTURE_START, 2), addUtcDays(FUTURE_START, 4));

    const approval = await approveLoan(t, approvedLoan);

    expect(await loanById(t, approvedLoan)).toMatchObject({ status: "approved" });
    expect(await loanById(t, conflictingLoan), "Conflicting pending request was not auto-rejected").toMatchObject({ status: "rejected" });
    expect(await loanById(t, handoffLoan), "Handoff request was auto-rejected").toMatchObject({ status: "requested" });
    expect(await loanById(t, secondConflict)).toMatchObject({ status: "rejected" });
    expect(approval.autoRejectedCount).toBe(2);
    expect(await listingById(t, listingId)).toMatchObject({ status: "unavailable" });
    const events = await eventsFor(t, conflictingLoan);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ actorId: users.alice, fromStatus: "requested", toStatus: "rejected" });
  });

  it("LOAN-TXN-11 treats two same-single-day requests as conflict but allows single-day handoff", async () => {
    const sameDay = createTest();
    const sameDayUsers = await seedUsers(sameDay);
    const sameDayListing = await seedListing(sameDay, sameDayUsers.alice);
    const firstSingle = await requestLoan(sameDay, sameDayListing, identities.bob, FUTURE_START, FUTURE_START);
    const secondSingle = await requestLoan(sameDay, sameDayListing, charlie, FUTURE_START, FUTURE_START);
    const sameDayApproval = await approveLoan(sameDay, firstSingle);
    expect(sameDayApproval.autoRejectedCount).toBe(1);
    expect(await loanById(sameDay, secondSingle)).toMatchObject({ status: "rejected" });

    const handoff = createTest();
    const handoffUsers = await seedUsers(handoff);
    const handoffListing = await seedListing(handoff, handoffUsers.alice);
    const singleDay = await requestLoan(handoff, handoffListing, identities.bob, FUTURE_START, FUTURE_START);
    const nextDay = await requestLoan(handoff, handoffListing, charlie, FUTURE_START, addUtcDays(FUTURE_START, 1));
    const handoffApproval = await approveLoan(handoff, singleDay);
    expect(handoffApproval.autoRejectedCount).toBe(0);
    expect(await loanById(handoff, nextDay), "Single-day handoff request was auto-rejected").toMatchObject({ status: "requested" });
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

  it("LOAN-TXN-03 leaves availability unchanged for rejection and pending cancellation", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const rejectedListing = await seedListing(t, users.alice, { name: "Reject" });
    const cancelledListing = await seedListing(t, users.alice, { name: "Cancel" });
    const rejectedLoan = await requestLoan(t, rejectedListing);
    const cancelledLoan = await requestLoan(t, cancelledListing);

    await t.withIdentity(identities.alice).mutation(api.loans.reject, { loanId: rejectedLoan });
    await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId: cancelledLoan });

    expect(await listingById(t, rejectedListing)).toMatchObject({ status: "available" });
    expect(await listingById(t, cancelledListing)).toMatchObject({ status: "available" });
  });

  it("LOAN-TXN-04 restores availability for approved cancellation and return with truthful results", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const cancelledListing = await seedListing(t, users.alice, { name: "Cancel approved" });
    const returnedListing = await seedListing(t, users.alice, { name: "Return approved" });
    const cancelledLoan = await requestLoan(t, cancelledListing);
    const returnedLoan = await requestLoan(t, returnedListing);
    await approveLoan(t, cancelledLoan);
    await approveLoan(t, returnedLoan);

    const cancelResult = await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId: cancelledLoan });
    const returnResult = await t.withIdentity(identities.alice).mutation(api.loans.markReturned, { loanId: returnedLoan });

    expect(cancelResult).toMatchObject({ loanId: cancelledLoan, availabilityRestored: true });
    expect(returnResult).toMatchObject({ loanId: returnedLoan, availabilityRestored: true });
    expect(await listingById(t, cancelledListing)).toMatchObject({ status: "available" });
    expect(await listingById(t, returnedListing)).toMatchObject({ status: "available" });
    expect((await eventsFor(t, cancelledLoan))[2]).toMatchObject({ actorId: users.bob, fromStatus: "approved", toStatus: "cancelled" });
    expect((await eventsFor(t, returnedLoan))[2]).toMatchObject({ actorId: users.alice, fromStatus: "approved", toStatus: "returned" });
  });

  it("LOAN-TXN-05 never restores soft-deleted listings through cancel or return", async () => {
    for (const action of ["cancel", "markReturned"] as const) {
      const t = createTest();
      const users = await seedUsers(t);
      const listingId = await seedListing(t, users.alice);
      const loanId = await requestLoan(t, listingId);
      await approveLoan(t, loanId);
      await t.run(async (ctx) => ctx.db.patch(listingId, { deletedAt: 0 }));

      const result = action === "cancel"
        ? await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId })
        : await t.withIdentity(identities.alice).mutation(api.loans.markReturned, { loanId });

      expect(result.availabilityRestored, "Deleted listing became available after return").toBe(false);
      const listing = await listingById(t, listingId);
      expect(listing?.deletedAt).toBe(0);
      expect(listing?.status, "Deleted listing became available after return").toBe("unavailable");
      expect(await t.query(api.listings.listPublic, {})).toEqual([]);
      expect(await eventsFor(t, loanId)).toHaveLength(3);
    }
  });

  it("LOAN-TXN-06 writes exactly one matching event per successful transition only", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);
    await approveLoan(t, loanId);
    await expectFailedActionUnchanged(t, "approve", loanId, listingId, identities.alice, "Only a requested loan can be approved", "Approved loan was approved twice");
    await t.withIdentity(identities.alice).mutation(api.loans.markReturned, { loanId });

    const events = await eventsFor(t, loanId);
    expect(events).toHaveLength(3);
    expect(events.map((event) => event.toStatus)).toEqual(["requested", "approved", "returned"]);
    expect(events.map((event) => event.actorId)).toEqual([users.bob, users.alice, users.alice]);
  });

  it("LOAN-TXN-07 keeps an occupied listing unavailable after cancel or return", async () => {
    for (const action of ["cancel", "markReturned"] as const) {
      const t = createTest();
      const users = await seedUsers(t);
      const listingId = await seedListing(t, users.alice);
      const loanId = await requestLoan(t, listingId);
      await approveLoan(t, loanId);
      const occupantId = await insertApprovedOccupant(t, listingId, users);

      const result = action === "cancel"
        ? await t.withIdentity(identities.bob).mutation(api.loans.cancel, { loanId })
        : await t.withIdentity(identities.alice).mutation(api.loans.markReturned, { loanId });

      expect(result.availabilityRestored).toBe(false);
      expect(await listingById(t, listingId)).toMatchObject({ status: "unavailable" });
      expect(await loanById(t, occupantId)).toMatchObject({ status: "approved" });
      expect(await eventsFor(t, loanId)).toHaveLength(3);
    }
  });

  it("LOAN-TXN-08 keeps the listing unavailable when the borrower requests a return", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);
    await approveLoan(t, loanId);
    const before = await listingById(t, listingId);

    await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId });

    expect(await listingById(t, listingId), "requestReturn changed listing availability").toMatchObject({ status: "unavailable" });
    expect((await listingById(t, listingId))?.status).toBe(before?.status);
    expect(await t.query(api.listings.listPublic, {}), "requestReturn exposed the listing publicly").toEqual([]);
    expect(await eventsFor(t, loanId)).toHaveLength(3);
  });

  it("LOAN-TXN-09 confirms returns only for live, unoccupied listings and reports the real result", async () => {
    for (const variant of ["live", "deleted", "occupied"] as const) {
      const t = createTest();
      const users = await seedUsers(t);
      const listingId = await seedListing(t, users.alice);
      const loanId = await requestLoan(t, listingId);
      await approveLoan(t, loanId);
      await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId });
      if (variant === "deleted") {
        await t.run(async (ctx) => ctx.db.patch(listingId, { deletedAt: 0 }));
      }
      if (variant === "occupied") {
        await insertApprovedOccupant(t, listingId, users);
      }

      const result = await t.withIdentity(identities.alice).mutation(api.loans.confirmReturned, { loanId });
      expect(result.availabilityRestored, `confirmReturned reported the wrong availability for a ${variant} listing`).toBe(variant === "live");
      expect(await loanById(t, loanId)).toMatchObject({ status: "returned" });
      expect(await listingById(t, listingId)).toMatchObject({
        status: variant === "live" ? "available" : "unavailable",
      });
      const events = await eventsFor(t, loanId);
      expect(events[events.length - 1]).toMatchObject({
        actorId: users.alice,
        fromStatus: "returnRequested",
        toStatus: "returned",
      });
    }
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
