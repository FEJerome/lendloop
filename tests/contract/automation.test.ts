import { beforeAll, describe, expect, it } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { internal } from "../../convex/_generated/api";
import { addUtcDays, todayUtc } from "../../convex/lib/loanDates";
import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  MAX_TIMESTAMP_SKEW_SECONDS,
  signAutomationPayload,
  verifyAutomationSignature,
} from "../../convex/lib/automationHmac";
import { shouldSendReminder } from "../../convex/lib/automationPolicy";
import {
  canonicalNotificationBody,
  loanNotificationMessage,
} from "../../convex/notifications";
import { createTest, identities } from "../helpers/convex";

const TEST_SECRET = "contract-test-hmac-secret";

beforeAll(() => {
  process.env.LENDLOOP_AUTOMATION_HMAC_SECRET = TEST_SECRET;
});

type TestContext = ReturnType<typeof createTest>;

async function signedHeaders(rawBody: string, timestampSeconds = Math.floor(Date.now() / 1000)) {
  return {
    "content-type": "application/json",
    [AUTOMATION_TIMESTAMP_HEADER]: String(timestampSeconds),
    [AUTOMATION_SIGNATURE_HEADER]: await signAutomationPayload(TEST_SECRET, timestampSeconds, rawBody),
  };
}

async function seedLoan(
  t: TestContext,
  overrides: Partial<{
    status: "requested" | "approved" | "returnRequested" | "rejected" | "cancelled" | "returned";
    endDate: string;
    lastReminderAt: number;
    deletedListing: boolean;
  }> = {},
): Promise<Id<"loans">> {
  return await t.run(async (ctx) => {
    const alice = await ctx.db.insert("users", {
      clerkUserId: identities.alice.subject,
      role: "user",
      trustedLender: false,
      displayName: identities.alice.name,
      createdAt: 1,
    });
    const bob = await ctx.db.insert("users", {
      clerkUserId: identities.bob.subject,
      role: "user",
      trustedLender: false,
      displayName: identities.bob.name,
      createdAt: 1,
    });
    const listing = await ctx.db.insert("listings", {
      ownerId: alice,
      name: "Cordless drill",
      category: "DIY & repair",
      condition: "good",
      description: "A tested drill with two batteries.",
      status: "unavailable",
      createdAt: 1,
      ...(overrides.deletedListing ? { deletedAt: 5 } : {}),
    });
    return await ctx.db.insert("loans", {
      listingId: listing,
      borrowerId: bob,
      lenderId: alice,
      startDate: addUtcDays(todayUtc(), 1),
      endDate: overrides.endDate ?? addUtcDays(todayUtc(), -1),
      status: overrides.status ?? "approved",
      createdAt: 1,
      ...(overrides.lastReminderAt !== undefined ? { lastReminderAt: overrides.lastReminderAt } : {}),
    });
  });
}

describe("AUTO-HMAC: signature verification helper", () => {
  const now = 1_800_000_000;

  it("AUTO-HMAC-01 accepts a valid signature and rejects wrong/stale/missing input", async () => {
    const rawBody = JSON.stringify({ loanId: "abc", utcDate: "2027-01-01" });
    const signature = await signAutomationPayload(TEST_SECRET, now, rawBody);

    await expect(
      verifyAutomationSignature({ secret: TEST_SECRET, timestamp: String(now), signature, rawBody, nowSeconds: now }),
    ).resolves.toEqual({ ok: true });

    // Valid signature over different bytes must not verify (tampering).
    const tampered = await verifyAutomationSignature({
      secret: TEST_SECRET, timestamp: String(now), signature, rawBody: `${rawBody} `, nowSeconds: now,
    });
    expect(tampered).toEqual({ ok: false, reason: "invalid-signature" });

    const wrongSecret = await verifyAutomationSignature({
      secret: "other-secret", timestamp: String(now), signature, rawBody, nowSeconds: now,
    });
    expect(wrongSecret.ok).toBe(false);

    const stale = await verifyAutomationSignature({
      secret: TEST_SECRET, timestamp: String(now - MAX_TIMESTAMP_SKEW_SECONDS - 1), signature, rawBody, nowSeconds: now,
    });
    expect(stale).toEqual({ ok: false, reason: "stale-timestamp" });

    const missing = await verifyAutomationSignature({
      secret: TEST_SECRET, timestamp: null, signature, rawBody, nowSeconds: now,
    });
    expect(missing).toEqual({ ok: false, reason: "missing-timestamp" });

    const garbage = await verifyAutomationSignature({
      secret: TEST_SECRET, timestamp: String(now), signature: "not-hex", rawBody, nowSeconds: now,
    });
    expect(garbage).toEqual({ ok: false, reason: "invalid-signature" });
  });
});

describe("AUTO-OVERDUE: signed overdue read", () => {
  it("AUTO-OVERDUE-01 reports approved and returnRequested past endDate only, with policy default", async () => {
    const t = createTest();
    const yesterday = addUtcDays(todayUtc(), -1);
    const overdueApproved = await seedLoan(t, { status: "approved", endDate: yesterday });
    await seedLoan(t, { status: "returnRequested", endDate: yesterday, deletedListing: true });
    await seedLoan(t, { status: "approved", endDate: todayUtc() }); // due today is not yet overdue
    await seedLoan(t, { status: "requested", endDate: yesterday });
    await seedLoan(t, { status: "returned", endDate: yesterday });

    const response = await t.fetch("/automation/overdue", {
      method: "GET",
      headers: await signedHeaders(""),
    });
    expect(response.status).toBe(200);
    const digest = await response.json();
    expect(digest.mode).toBe("daily"); // no settings row => default daily
    expect(digest.overdue).toHaveLength(2);
    expect(digest.overdue[0].loanId).toBe(overdueApproved);
    expect(digest.overdue[0].listingName).toBe("Cordless drill");
    expect(digest.overdue[0].borrowerDisplayName).toBe(identities.bob.name);
    // Soft-deleted listings are still reported (their row, and name, remain).
    expect(digest.overdue[1].listingName).toBe("Cordless drill");
  });

  it("AUTO-OVERDUE-02 reflects the configured once policy", async () => {
    const t = createTest();
    await t.run(async (ctx) => {
      const admin = await ctx.db.insert("users", {
        clerkUserId: identities.admin.subject, role: "admin", trustedLender: false,
        displayName: identities.admin.name, createdAt: 1,
      });
      await ctx.db.insert("appSettings", { key: "global", overdueReminderMode: "once", updatedBy: admin, updatedAt: 1 });
    });
    const response = await t.fetch("/automation/overdue", { method: "GET", headers: await signedHeaders("") });
    expect((await response.json()).mode).toBe("once");
  });
});

describe("AUTO-HTTP: signed endpoint rejections", () => {
  it("AUTO-HTTP-01 rejects unsigned, wrongly signed, and stale requests with 401 and zero writes", async () => {
    const t = createTest();
    await seedLoan(t, { status: "approved", endDate: addUtcDays(todayUtc(), -1) });

    const unsigned = await t.fetch("/automation/overdue", { method: "GET" });
    expect(unsigned.status, "Unsigned request must be rejected").toBe(401);

    const wrong = await t.fetch("/automation/overdue", {
      method: "GET",
      headers: {
        [AUTOMATION_TIMESTAMP_HEADER]: String(Math.floor(Date.now() / 1000)),
        [AUTOMATION_SIGNATURE_HEADER]: "0".repeat(64),
      },
    });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error).toBe("invalid-signature");

    const staleTimestamp = Math.floor(Date.now() / 1000) - MAX_TIMESTAMP_SKEW_SECONDS - 60;
    const stale = await t.fetch("/automation/overdue", {
      method: "GET",
      headers: await signedHeaders("", staleTimestamp),
    });
    expect(stale.status).toBe(401);
    expect((await stale.json()).error).toBe("stale-timestamp");

    // POST endpoints reject unsigned writes too, with zero side effects.
    const unsignedPost = await t.fetch("/automation/reminder-receipt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ loanId: "any", utcDate: todayUtc() }),
    });
    expect(unsignedPost.status).toBe(401);
    const unsignedNotify = await t.fetch("/automation/notification-receipt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ eventId: "e", loanId: "any" }),
    });
    expect(unsignedNotify.status).toBe(401);

    const receipts = await t.run(async (ctx) => await ctx.db.query("automationReceipts").collect());
    expect(receipts, "Rejected automation requests must not write anything").toHaveLength(0);
  });
});

describe("AUTO-RECEIPT: idempotent reminder write-back", () => {
  it("AUTO-RECEIPT-01 inserts once, patches lastReminderAt, and dedupes replays", async () => {
    const t = createTest();
    const loanId = await seedLoan(t, { status: "approved", endDate: addUtcDays(todayUtc(), -1) });
    const utcDate = todayUtc();

    const first = await t.fetch("/automation/reminder-receipt", {
      method: "POST",
      headers: await signedHeaders(JSON.stringify({ loanId, utcDate })),
      body: JSON.stringify({ loanId, utcDate }),
    });
    expect(first.status).toBe(200);
    expect((await first.json()).inserted).toBe(true);

    const afterFirst = await t.run(async (ctx) => await ctx.db.get(loanId));
    expect(afterFirst?.lastReminderAt).toBeDefined();

    // Replay the exact same signed request: no new receipt, no second patch.
    const before = await t.run(async (ctx) => ({
      receipts: await ctx.db.query("automationReceipts").collect(),
      loan: await ctx.db.get(loanId),
    }));
    const replay = await t.fetch("/automation/reminder-receipt", {
      method: "POST",
      headers: await signedHeaders(JSON.stringify({ loanId, utcDate })),
      body: JSON.stringify({ loanId, utcDate }),
    });
    expect(replay.status).toBe(200);
    expect((await replay.json()).inserted, "Repeated receipt must be a no-op").toBe(false);

    const after = await t.run(async (ctx) => ({
      receipts: await ctx.db.query("automationReceipts").collect(),
      loan: await ctx.db.get(loanId),
    }));
    expect(after.receipts).toHaveLength(before.receipts.length);
    expect(after.loan?.lastReminderAt).toEqual(before.loan?.lastReminderAt);
  });

  it("AUTO-RECEIPT-02 rejects malformed dates and unknown loans", async () => {
    const t = createTest();
    const loanId = await seedLoan(t);
    await expect(
      t.mutation(internal.automation.recordReminderReceipt, { loanId, utcDate: "03-12-2026" }),
    ).rejects.toThrow(/YYYY-MM-DD/);

    // Unknown loan id: 400 (deterministic rejection), never a retryable 500.
    const unknownId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("loans", {
        listingId: (await ctx.db.query("listings").first())!._id,
        borrowerId: (await ctx.db.query("users").first())!._id,
        lenderId: (await ctx.db.query("users").first())!._id,
        startDate: todayUtc(), endDate: todayUtc(), status: "cancelled", createdAt: 1,
      });
      await ctx.db.delete(id);
      return id;
    });
    const body = JSON.stringify({ loanId: unknownId, utcDate: todayUtc() });
    const response = await t.fetch("/automation/reminder-receipt", {
      method: "POST",
      headers: await signedHeaders(body),
      body,
    });
    expect(response.status, "Unknown loan must be a deterministic 400").toBe(400);
    expect((await response.json()).error).toBe("unknown-loan");
    const receipts = await t.run(async (ctx) => await ctx.db.query("automationReceipts").collect());
    expect(receipts).toHaveLength(0);
  });
});

describe("AUTO-POLICY: daily/once filtering", () => {
  const dayMs = Date.UTC(2027, 0, 10, 9);

  it("AUTO-POLICY-01 daily allows one per UTC date; once allows one per overdue period", () => {
    expect(shouldSendReminder("daily", undefined, dayMs)).toBe(true);
    expect(shouldSendReminder("once", undefined, dayMs)).toBe(true);
    expect(shouldSendReminder("daily", dayMs, dayMs + 3_600_000)).toBe(false); // same UTC day
    expect(shouldSendReminder("daily", dayMs, dayMs + 86_400_000)).toBe(true); // next UTC day
    expect(shouldSendReminder("once", dayMs, dayMs + 86_400_000)).toBe(false); // forever after first
  });
});

describe("AUTO-NOTIFY: notification receipts and wire format", () => {
  it("AUTO-NOTIFY-01 notification receipt dedupes on notify:{eventId}", async () => {
    const t = createTest();
    const loanId = await seedLoan(t);
    const first = await t.mutation(internal.automation.recordNotificationReceipt, {
      eventId: "event-1", loanId, result: "logged",
    });
    expect(first.inserted).toBe(true);
    const replay = await t.mutation(internal.automation.recordNotificationReceipt, {
      eventId: "event-1", loanId, result: "logged",
    });
    expect(replay.inserted).toBe(false);
    expect(replay.receiptId).toEqual(first.receiptId);
    const receipts = await t.run(async (ctx) => await ctx.db.query("automationReceipts").collect());
    expect(receipts).toHaveLength(1);
    expect(receipts[0].key).toBe("notify:event-1");
  });

  it("AUTO-NOTIFY-02 signed receipt lookup reports replay state without writes", async () => {
    const t = createTest();
    const loanId = await seedLoan(t);
    const path = "/automation/notification-receipt?eventId=event-1";

    const missingSignature = await t.fetch(path, { method: "GET" });
    expect(missingSignature.status).toBe(401);

    const before = await t.fetch(path, { method: "GET", headers: await signedHeaders("") });
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({ exists: false });

    await t.mutation(internal.automation.recordNotificationReceipt, {
      eventId: "event-1", loanId, result: "logged",
    });
    const after = await t.fetch(path, { method: "GET", headers: await signedHeaders("") });
    expect(after.status).toBe(200);
    expect(await after.json()).toEqual({ exists: true });

    const receipts = await t.run(async (ctx) => await ctx.db.query("automationReceipts").collect());
    expect(receipts).toHaveLength(1);
  });

  it("AUTO-NOTIFY-03 canonical body has a fixed key order and messages cover all types", () => {
    const body = canonicalNotificationBody({
      eventId: "e1", loanId: "l1", type: "requested",
      listingName: "Drill", recipientDisplayName: "Alice", message: "msg",
    });
    expect(body).toBe(
      '{"eventId":"e1","loanId":"l1","type":"requested","listingName":"Drill","recipientDisplayName":"Alice","message":"msg"}',
    );
    for (const type of ["requested", "approved", "rejected", "cancelled", "returnRequested", "returned"] as const) {
      expect(loanNotificationMessage(type, "Drill", "Bob")).toContain("Drill");
    }
  });
});
