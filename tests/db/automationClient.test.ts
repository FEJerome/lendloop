import { describe, expect, it } from "vitest";
import { createAutomationServiceClient } from "../../src/lib/automation/serviceClient";
import { notificationsFromLoanMutation } from "../../src/lib/automation/notificationPayload";
import {
  pgQuery,
  rpc,
  todayPlus,
  userClient,
} from "./helpers/clients";
import { getSupabaseEnv } from "./helpers/env";

function automationClient() {
  const env = getSupabaseEnv();
  return createAutomationServiceClient({
    SUPABASE_URL: env.url,
    SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
  });
}

async function createListing(): Promise<string> {
  const result = await rpc<{ listing_id: string }>(userClient("lender"), "create_listing", {
    p_name: `Automation adapter ${crypto.randomUUID().slice(0, 8)}`,
    p_category: "Outdoor",
    p_condition: "new",
    p_description: "Synthetic listing for live application/database adapter verification.",
  });
  if (result.error || !result.data) throw new Error(`create_listing failed: ${result.error?.message}`);
  return result.data.listing_id;
}

async function requestLoan(listingId: string, borrower: "borrower" | "borrower2" | "outsider") {
  const result = await rpc<{
    loan_id: string;
    event_id: string;
    notification: Record<string, unknown>;
  }>(userClient(borrower), "request_loan", {
    p_listing_id: listingId,
    p_start_date: todayPlus(1),
    p_end_date: todayPlus(3),
  });
  if (result.error || !result.data) throw new Error(`request_loan failed: ${result.error?.message}`);
  return result.data;
}

describe("live application/database automation adapter", () => {
  it("maps the real overdue digest and idempotent reminder receipts", async () => {
    const listingId = await createListing();
    const requested = await requestLoan(listingId, "borrower");
    const approved = await rpc(userClient("lender"), "approve_loan", {
      p_loan_id: requested.loan_id,
    });
    expect(approved.error).toBeNull();
    await pgQuery(
      "update public.loans set start_date = (now() at time zone 'utc')::date - 5, end_date = (now() at time zone 'utc')::date - 1 where id = $1",
      [requested.loan_id],
    );

    const client = automationClient();
    const digest = await client.getOverdueDigest();
    expect(Number.isFinite(digest.now)).toBe(true);
    const row = digest.overdue.find((loan) => loan.loanId === requested.loan_id);
    expect(row).toMatchObject({
      loanId: requested.loan_id,
      listingName: expect.any(String),
      borrowerDisplayName: expect.any(String),
      lenderDisplayName: expect.any(String),
      endDate: expect.any(String),
    });

    const utcDate = todayPlus(0);
    const first = await client.recordReminderReceipt({
      loanId: requested.loan_id,
      utcDate,
      result: "live-adapter-test",
    });
    expect(first).toMatchObject({
      key: `overdue:${requested.loan_id}:${utcDate}`,
      inserted: true,
    });
    const replay = await client.recordReminderReceipt({
      loanId: requested.loan_id,
      utcDate,
      result: "live-adapter-replay",
    });
    expect(replay.inserted).toBe(false);
    expect(replay.receiptId).toBe(first.receiptId);

    await rpc(userClient("lender"), "mark_returned", { p_loan_id: requested.loan_id });
  });

  it("maps real pending payloads and notification receipts through PostgREST", async () => {
    const requested = await requestLoan(await createListing(), "borrower");
    const [canonical] = notificationsFromLoanMutation(requested);
    expect(canonical).toMatchObject({
      eventId: requested.event_id,
      loanId: requested.loan_id,
      type: "requested",
    });

    await pgQuery("update public.loan_events set created_at = now() - interval '15 minutes' where id = $1", [
      requested.event_id,
    ]);
    const client = automationClient();
    const pending = await client.listPendingNotifications({ olderThanMs: 600_000, limit: 200 });
    const pendingEvent = pending.notifications.find((item) => item.eventId === requested.event_id);
    expect(pendingEvent).toEqual(canonical);

    await expect(client.notificationReceiptExists(requested.event_id)).resolves.toEqual({ exists: false });
    const first = await client.recordNotificationReceipt({
      eventId: requested.event_id,
      loanId: requested.loan_id,
      result: "live-adapter-test",
    });
    expect(first).toMatchObject({ key: `notify:${requested.event_id}`, inserted: true });
    const replay = await client.recordNotificationReceipt({
      eventId: requested.event_id,
      loanId: requested.loan_id,
      result: "live-adapter-replay",
    });
    expect(replay.inserted).toBe(false);
    expect(replay.receiptId).toBe(first.receiptId);
    await expect(client.notificationReceiptExists(requested.event_id)).resolves.toEqual({ exists: true });

    const after = await client.listPendingNotifications({ olderThanMs: 600_000, limit: 200 });
    expect(after.notifications.some((item) => item.eventId === requested.event_id)).toBe(false);
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: requested.loan_id });
  });

  it("collects the primary approval and every real auto-rejection notification", async () => {
    const listingId = await createListing();
    const first = await requestLoan(listingId, "borrower");
    const second = await requestLoan(listingId, "borrower2");
    const approved = await rpc<Record<string, unknown>>(userClient("lender"), "approve_loan", {
      p_loan_id: first.loan_id,
    });
    expect(approved.error).toBeNull();

    const notifications = notificationsFromLoanMutation(approved.data);
    expect(notifications[0]?.eventId).toBe(approved.data?.event_id);
    expect(notifications.length).toBeGreaterThanOrEqual(2);
    expect(notifications.at(-1)?.loanId).toBe(second.loan_id);
    expect(notifications.at(-1)?.type).toBe("rejected");

    await rpc(userClient("lender"), "cancel_loan", { p_loan_id: first.loan_id });
  });
});
