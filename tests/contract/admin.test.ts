import { afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { todayUtc, addUtcDays } from "../../convex/lib/loanDates";
import { createTest, identities } from "../helpers/convex";

const charlie = { subject: "test-charlie", name: "Charlie Example" } as const;
const noProfile = { subject: "test-no-profile", name: "No Profile" } as const;
const FUTURE_START = addUtcDays(todayUtc(), 30);
const FUTURE_END = addUtcDays(todayUtc(), 31);

type TestContext = ReturnType<typeof createTest>;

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
      admin: await insert(identities.admin.subject, identities.admin.name, "admin"),
    };
  });
}

async function seedListing(
  t: TestContext,
  ownerId: Id<"users">,
  overrides: Partial<{ name: string }> = {},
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
) {
  return await t.withIdentity(borrower).mutation(api.loans.request, {
    listingId,
    startDate: FUTURE_START,
    endDate: FUTURE_END,
  });
}

async function dbSnapshot(t: TestContext) {
  return await t.run(async (ctx) => ({
    users: await ctx.db.query("users").collect(),
    listings: await ctx.db.query("listings").collect(),
    loans: await ctx.db.query("loans").collect(),
    loanEvents: await ctx.db.query("loanEvents").collect(),
    appSettings: await ctx.db.query("appSettings").collect(),
    automationReceipts: await ctx.db.query("automationReceipts").collect(),
  }));
}

const adminQueries = ["listLoans", "listListings", "listUsers", "getSettings"] as const;

describe("ADMIN-AUTH authorization contracts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("ADMIN-AUTH-01 rejects anonymous callers on every admin function with zero writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const before = await dbSnapshot(t);

    for (const name of adminQueries) {
      await expectRejection(t.query(api.admin[name], {}), "Not authenticated", `Anonymous ${name} unexpectedly succeeded`);
    }
    await expectRejection(
      t.mutation(api.admin.softDeleteListing, { listingId }),
      "Not authenticated",
      "Anonymous softDeleteListing unexpectedly succeeded",
    );
    await expectRejection(
      t.mutation(api.admin.setTrustedLender, { userId: users.alice, trusted: true }),
      "Not authenticated",
      "Anonymous setTrustedLender unexpectedly succeeded",
    );
    await expectRejection(
      t.mutation(api.admin.setOverdueReminderMode, { mode: "once" }),
      "Not authenticated",
      "Anonymous setOverdueReminderMode unexpectedly succeeded",
    );

    expect(await dbSnapshot(t), "Anonymous admin call wrote data").toEqual(before);
  });

  it("ADMIN-AUTH-02 rejects non-admin users on every admin function with zero writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const bob = t.withIdentity(identities.bob);
    const before = await dbSnapshot(t);

    for (const name of adminQueries) {
      await expectRejection(bob.query(api.admin[name], {}), "Admin access required", `Non-admin ${name} unexpectedly succeeded`);
    }
    await expectRejection(
      bob.mutation(api.admin.softDeleteListing, { listingId }),
      "Admin access required",
      "Non-admin softDeleteListing unexpectedly succeeded",
    );
    await expectRejection(
      bob.mutation(api.admin.setTrustedLender, { userId: users.alice, trusted: true }),
      "Admin access required",
      "Non-admin setTrustedLender unexpectedly succeeded",
    );
    await expectRejection(
      bob.mutation(api.admin.setOverdueReminderMode, { mode: "once" }),
      "Admin access required",
      "Non-admin setOverdueReminderMode unexpectedly succeeded",
    );

    expect(await dbSnapshot(t), "Non-admin admin call wrote data").toEqual(before);
  });

  it("ADMIN-AUTH-03 rejects authenticated callers without a profile with zero writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const stranger = t.withIdentity(noProfile);
    const before = await dbSnapshot(t);

    for (const name of adminQueries) {
      await expectRejection(stranger.query(api.admin[name], {}), "User profile is not initialized", `Uninitialized ${name} unexpectedly succeeded`);
    }
    await expectRejection(
      stranger.mutation(api.admin.softDeleteListing, { listingId }),
      "User profile is not initialized",
      "Uninitialized softDeleteListing unexpectedly succeeded",
    );
    await expectRejection(
      stranger.mutation(api.admin.setTrustedLender, { userId: users.alice, trusted: true }),
      "User profile is not initialized",
      "Uninitialized setTrustedLender unexpectedly succeeded",
    );
    await expectRejection(
      stranger.mutation(api.admin.setOverdueReminderMode, { mode: "once" }),
      "User profile is not initialized",
      "Uninitialized setOverdueReminderMode unexpectedly succeeded",
    );

    expect(await dbSnapshot(t), "Uninitialized admin call wrote data").toEqual(before);
  });

  it("ADMIN-ROLE-01 keeps the server allowlist as the only role path", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const admin = t.withIdentity(identities.admin);

    // trustedLender is never a role path: a trusted non-admin stays locked out.
    await admin.mutation(api.admin.setTrustedLender, { userId: users.bob, trusted: true });
    const bobAfterTrust = await t.run(async (ctx) => ctx.db.get(users.bob));
    expect(bobAfterTrust).toMatchObject({ role: "user", trustedLender: true });
    await expectRejection(
      t.withIdentity(identities.bob).query(api.admin.listLoans, {}),
      "Admin access required",
      "Trusted lender gained admin read access",
    );

    // Allowlist promotion grants access; demotion revokes it again.
    vi.stubEnv("ADMIN_CLERK_USER_IDS", identities.admin.subject);
    await admin.mutation(api.users.ensure, {});
    expect(await t.withIdentity(identities.admin).query(api.users.current, {})).toMatchObject({ role: "admin" });
    await expect(admin.query(api.admin.getSettings, {})).resolves.toEqual({ overdueReminderMode: "daily" });

    vi.stubEnv("ADMIN_CLERK_USER_IDS", "");
    await admin.mutation(api.users.ensure, {});
    expect(await t.withIdentity(identities.admin).query(api.users.current, {})).toMatchObject({ role: "user" });
    await expectRejection(
      admin.query(api.admin.getSettings, {}),
      "Admin access required",
      "Demoted admin kept admin access",
    );

    // No admin mutation may set role directly: alice stays a plain user throughout.
    expect(await t.run(async (ctx) => ctx.db.get(users.alice))).toMatchObject({ role: "user" });
    expect(await t.run(async (ctx) => ctx.db.get(listingId))).toMatchObject({ name: "Cordless drill" });
  });
});

describe("ADMIN-LOANS read contracts", () => {
  it("ADMIN-LOANS-01 lists every loan newest first with whitelisted fields and both party names", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const firstListing = await seedListing(t, users.alice, { name: "Cordless drill" });
    const secondListing = await seedListing(t, users.alice, { name: "Garden rake" });
    const firstLoan = await requestLoan(t, firstListing, identities.bob);
    const secondLoan = await requestLoan(t, secondListing, charlie);

    const loans = await t.withIdentity(identities.admin).query(api.admin.listLoans, {});

    expect(loans.map((loan) => loan._id), "Loans are not newest first").toEqual([secondLoan, firstLoan]);
    expect(loans[0]).toMatchObject({
      listingName: "Garden rake",
      borrowerName: charlie.name,
      lenderName: identities.alice.name,
      startDate: FUTURE_START,
      endDate: FUTURE_END,
      status: "requested",
    });
    const expectedKeys = ["_id", "borrowerName", "createdAt", "endDate", "lenderName", "listingId", "listingName", "startDate", "status"];
    for (const loan of loans) {
      expect(Object.keys(loan).sort(), "Admin loan response fields drifted").toEqual(expectedKeys);
    }
    expect(JSON.stringify(loans), "clerkUserId leaked into admin loan response").not.toContain("clerkUserId");
    expect(JSON.stringify(loans), "A clerk subject leaked into admin loan response").not.toContain(identities.alice.subject);
  });
});

describe("ADMIN-DEL soft-delete contracts", () => {
  it("ADMIN-DEL-01 soft-deletes idempotently, hides publicly, and retains loans and events", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    const loanId = await requestLoan(t, listingId);
    await t.withIdentity(identities.alice).mutation(api.loans.approve, { loanId });
    const admin = t.withIdentity(identities.admin);

    const firstResult = await admin.mutation(api.admin.softDeleteListing, { listingId });
    const afterFirst = await t.run(async (ctx) => ctx.db.get(listingId));
    expect(firstResult).toBe(listingId);
    expect(afterFirst?.deletedAt, "Soft delete did not set deletedAt").toEqual(expect.any(Number));

    // Repeat delete is a no-op.
    const secondResult = await admin.mutation(api.admin.softDeleteListing, { listingId });
    const afterSecond = await t.run(async (ctx) => ctx.db.get(listingId));
    expect(secondResult).toBe(listingId);
    expect(afterSecond?.deletedAt, "Repeat soft delete changed deletedAt").toBe(afterFirst?.deletedAt);

    // Public discovery and new requests exclude the deleted listing.
    expect(await t.query(api.listings.listPublic, {}), "Soft-deleted listing stayed public").toEqual([]);
    await expectRejection(
      requestLoan(t, listingId, charlie),
      "Listing is not available for a new loan request",
      "New request accepted for a soft-deleted listing",
    );

    // Active loan and audit history are retained.
    expect(await t.run(async (ctx) => ctx.db.get(loanId))).toMatchObject({ status: "approved" });
    expect(await t.run(async (ctx) => ctx.db.query("loanEvents").withIndex("by_loan", (q) => q.eq("loanId", loanId)).collect()))
      .toHaveLength(2);

    // Availability restoration still honors the not-deleted rule on return.
    await t.withIdentity(identities.bob).mutation(api.loans.requestReturn, { loanId });
    const confirm = await t.withIdentity(identities.alice).mutation(api.loans.confirmReturned, { loanId });
    expect(confirm.availabilityRestored, "Deleted listing became available after return").toBe(false);
    const finalListing = await t.run(async (ctx) => ctx.db.get(listingId));
    expect(finalListing).toMatchObject({ status: "unavailable" });
    expect(finalListing?.deletedAt).toBe(afterFirst?.deletedAt);
  });

  it("ADMIN-DEL-02 rejects soft delete of a missing listing without writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const listingId = await seedListing(t, users.alice);
    await t.run(async (ctx) => ctx.db.delete(listingId));
    const before = await dbSnapshot(t);

    await expectRejection(
      t.withIdentity(identities.admin).mutation(api.admin.softDeleteListing, { listingId }),
      "Listing not found",
      "Soft delete of a missing listing unexpectedly succeeded",
    );
    expect(await dbSnapshot(t), "Missing-listing soft delete wrote data").toEqual(before);
  });
});

describe("ADMIN-TRUST trusted lender contracts", () => {
  it("ADMIN-TRUST-01 flips trustedLender both ways and rejects a missing target without writes", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const admin = t.withIdentity(identities.admin);

    expect(await admin.mutation(api.admin.setTrustedLender, { userId: users.alice, trusted: true })).toBe(users.alice);
    expect(await t.run(async (ctx) => ctx.db.get(users.alice))).toMatchObject({ trustedLender: true });

    expect(await admin.mutation(api.admin.setTrustedLender, { userId: users.alice, trusted: false })).toBe(users.alice);
    expect(await t.run(async (ctx) => ctx.db.get(users.alice))).toMatchObject({ trustedLender: false });

    const ghostId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("users", {
        clerkUserId: "test-ghost",
        role: "user",
        trustedLender: false,
        displayName: "Ghost",
        createdAt: 1,
      });
      await ctx.db.delete(id);
      return id;
    });
    const before = await dbSnapshot(t);
    await expectRejection(
      admin.mutation(api.admin.setTrustedLender, { userId: ghostId, trusted: true }),
      "User not found",
      "Trusted-lender change on a missing user unexpectedly succeeded",
    );
    expect(await dbSnapshot(t), "Missing-user trusted-lender change wrote data").toEqual(before);
  });
});

describe("ADMIN-SET settings contracts", () => {
  it("ADMIN-SET-01 defaults to daily without a row, then switches modes on a singleton with audit fields", async () => {
    const t = createTest();
    const users = await seedUsers(t);
    const admin = t.withIdentity(identities.admin);

    // Default without a seed row, and the read must not insert one.
    expect(await admin.query(api.admin.getSettings, {})).toEqual({ overdueReminderMode: "daily" });
    expect(await t.run(async (ctx) => ctx.db.query("appSettings").collect()), "Settings read inserted a row").toEqual([]);

    // First write creates the singleton with updatedBy/updatedAt.
    const firstWrite = await admin.mutation(api.admin.setOverdueReminderMode, { mode: "once" });
    expect(firstWrite).toMatchObject({ overdueReminderMode: "once", updatedAt: expect.any(Number) });
    const rows = await t.run(async (ctx) => ctx.db.query("appSettings").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: "global",
      overdueReminderMode: "once",
      updatedBy: users.admin,
      updatedAt: firstWrite.updatedAt,
    });
    expect(await admin.query(api.admin.getSettings, {})).toEqual({
      overdueReminderMode: "once",
      updatedAt: firstWrite.updatedAt,
    });

    // Switching back patches the same singleton instead of inserting.
    const secondWrite = await admin.mutation(api.admin.setOverdueReminderMode, { mode: "daily" });
    const afterSwitch = await t.run(async (ctx) => ctx.db.query("appSettings").collect());
    expect(afterSwitch, "Settings switch inserted a second row").toHaveLength(1);
    expect(afterSwitch[0]._id).toBe(rows[0]._id);
    expect(afterSwitch[0]).toMatchObject({
      overdueReminderMode: "daily",
      updatedBy: users.admin,
      updatedAt: secondWrite.updatedAt,
    });
    expect(afterSwitch[0].updatedAt).toBeGreaterThanOrEqual(rows[0].updatedAt);
  });
});
