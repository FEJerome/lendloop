import { describe, expect, it } from "vitest";
import {
  anonClient,
  loadContext,
  pgQuery,
  rpc,
  serviceClient,
  todayPlus,
  userClient,
} from "./helpers/clients";

type ReceiptResult = { key: string; inserted: boolean; receipt_id: string };

async function createListing(): Promise<string> {
  const result = await rpc<{ listing_id: string }>(userClient("lender"), "create_listing", {
    p_name: `Automation tool ${crypto.randomUUID().slice(0, 8)}`,
    p_category: "Outdoor",
    p_condition: "new",
    p_description: "An outdoor tool for automation tests.",
  });
  if (result.error || !result.data) throw new Error(`create_listing failed: ${result.error?.message}`);
  return result.data.listing_id;
}

async function requestAndApprove(
  listingId: string,
  borrower: "borrower" | "borrower2" | "outsider",
): Promise<string> {
  const requested = await rpc<{ loan_id: string }>(userClient(borrower), "request_loan", {
    p_listing_id: listingId,
    p_start_date: todayPlus(1),
    p_end_date: todayPlus(3),
  });
  if (requested.error || !requested.data) throw new Error(`request failed: ${requested.error?.message}`);
  const approved = await rpc(userClient("lender"), "approve_loan", { p_loan_id: requested.data.loan_id });
  if (approved.error) throw new Error(`approve failed: ${approved.error.message}`);
  return requested.data.loan_id;
}

/** Push a loan's whole window into the past to make it overdue (fixture-only). */
async function makeOverdue(loanId: string): Promise<void> {
  await pgQuery(
    `update public.loans
     set start_date = (now() at time zone 'utc')::date - 5,
         end_date = (now() at time zone 'utc')::date - 1
     where id = $1`,
    [loanId],
  );
}

describe("overdue digest", () => {
  it("is service-role only", async () => {
    const anon = await rpc(anonClient(), "overdue_digest");
    expect(anon.error).not.toBeNull();
    const user = await rpc(userClient("borrower"), "overdue_digest");
    expect(user.error).not.toBeNull();
    const service = await rpc(serviceClient(), "overdue_digest");
    expect(service.error).toBeNull();
  });

  it("reports still-borrowed loans past their end date with the global policy mode", async () => {
    await pgQuery("delete from public.app_settings where key = 'global'");

    const overdueApproved = await requestAndApprove(await createListing(), "borrower");
    await makeOverdue(overdueApproved);

    const overdueReturnRequested = await requestAndApprove(await createListing(), "borrower2");
    const rr = await rpc(userClient("borrower2"), "request_return", {
      p_loan_id: overdueReturnRequested,
    });
    expect(rr.error).toBeNull();
    await makeOverdue(overdueReturnRequested);

    const notOverdue = await requestAndApprove(await createListing(), "outsider");

    const digest = await rpc<{
      mode: string;
      now: string;
      overdue: Array<{ loan_id: string; end_date: string }>;
    }>(serviceClient(), "overdue_digest");
    expect(digest.error).toBeNull();
    expect(digest.data!.mode).toBe("daily");
    const ids = digest.data!.overdue.map((row) => row.loan_id);
    expect(ids).toContain(overdueApproved);
    expect(ids).toContain(overdueReturnRequested);
    expect(ids).not.toContain(notOverdue);

    // Cleanup: return all three loans.
    for (const loanId of [overdueApproved, overdueReturnRequested, notOverdue]) {
      const status = (
        await pgQuery<{ status: string }>("select status from public.loans where id = $1", [loanId])
      )[0].status;
      if (status === "approved") {
        await rpc(userClient("lender"), "mark_returned", { p_loan_id: loanId });
      } else if (status === "returnRequested") {
        await rpc(userClient("lender"), "confirm_returned", { p_loan_id: loanId });
      }
    }
  });
});

describe("idempotent reminder receipts", () => {
  it("records once per deterministic key and never moves last_reminder_at twice", async () => {
    const loanId = await requestAndApprove(await createListing(), "borrower");
    await makeOverdue(loanId);
    const reminderDate = todayPlus(0);

    const first = await rpc<ReceiptResult>(serviceClient(), "record_overdue_reminder_receipt", {
      p_loan_id: loanId,
      p_utc_date: reminderDate,
      p_result: "mock-logged",
    });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({
      key: `overdue:${loanId}:${reminderDate}`,
      inserted: true,
    });

    const afterFirst = await pgQuery<{ last_reminder_at: string | null }>(
      "select last_reminder_at from public.loans where id = $1",
      [loanId],
    );
    expect(afterFirst[0].last_reminder_at).not.toBeNull();

    // Same-day repeat (same deterministic key): no-op success, nothing moves.
    const repeat = await rpc<ReceiptResult>(serviceClient(), "record_overdue_reminder_receipt", {
      p_loan_id: loanId,
      p_utc_date: reminderDate,
      p_result: "mock-logged-again",
    });
    expect(repeat.error).toBeNull();
    expect(repeat.data!.inserted).toBe(false);
    expect(repeat.data!.receipt_id).toBe(first.data!.receipt_id);

    const afterRepeat = await pgQuery<{ last_reminder_at: string | null }>(
      "select last_reminder_at from public.loans where id = $1",
      [loanId],
    );
    expect(afterRepeat[0].last_reminder_at).toEqual(afterFirst[0].last_reminder_at);

    const receipts = await pgQuery<{ count: string }>(
      "select count(*)::text as count from public.automation_receipts where key = $1",
      [first.data!.key],
    );
    expect(receipts[0].count).toBe("1");

    // A different reminder date is a different key (daily policy next day).
    const nextDay = await rpc<ReceiptResult>(serviceClient(), "record_overdue_reminder_receipt", {
      p_loan_id: loanId,
      p_utc_date: todayPlus(1),
    });
    expect(nextDay.error).toBeNull();
    expect(nextDay.data!.inserted).toBe(true);

    const badLoan = await rpc(serviceClient(), "record_overdue_reminder_receipt", {
      p_loan_id: crypto.randomUUID(),
      p_utc_date: reminderDate,
    });
    expect(badLoan.error?.message).toContain("Loan not found");

    const badDate = await rpc(serviceClient(), "record_overdue_reminder_receipt", {
      p_loan_id: loanId,
      p_utc_date: "not-a-date",
    });
    expect(badDate.error).not.toBeNull();

    // Non-service roles cannot write receipts.
    const denied = await rpc(userClient("borrower"), "record_overdue_reminder_receipt", {
      p_loan_id: loanId,
      p_utc_date: reminderDate,
    });
    expect(denied.error).not.toBeNull();

    await rpc(userClient("lender"), "mark_returned", { p_loan_id: loanId });
  });
});

describe("notification receipts and pending-event recovery", () => {
  it("implements notification_receipt_exists and idempotent record_notification_receipt", async () => {
    const listingId = await createListing();
    const requested = await rpc<{ loan_id: string; event_id: string }>(
      userClient("borrower"),
      "request_loan",
      { p_listing_id: listingId, p_start_date: todayPlus(1), p_end_date: todayPlus(2) },
    );
    const { loan_id: loanId, event_id: eventId } = requested.data!;

    const before = await rpc<{ exists: boolean }>(serviceClient(), "notification_receipt_exists", {
      p_event_id: eventId,
    });
    expect(before.error).toBeNull();
    expect(before.data!.exists).toBe(false);

    const first = await rpc<ReceiptResult>(serviceClient(), "record_notification_receipt", {
      p_event_id: eventId,
      p_loan_id: loanId,
      p_result: "delivered-to-mock-log",
    });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ key: `notify:${eventId}`, inserted: true });

    const after = await rpc<{ exists: boolean }>(serviceClient(), "notification_receipt_exists", {
      p_event_id: eventId,
    });
    expect(after.data!.exists).toBe(true);

    // Replay: no duplicate business effect.
    const replay = await rpc<ReceiptResult>(serviceClient(), "record_notification_receipt", {
      p_event_id: eventId,
      p_loan_id: loanId,
      p_result: "replayed",
    });
    expect(replay.data!.inserted).toBe(false);
    expect(replay.data!.receipt_id).toBe(first.data!.receipt_id);

    const receipts = await pgQuery<{ count: string }>(
      "select count(*)::text as count from public.automation_receipts where key = $1",
      [`notify:${eventId}`],
    );
    expect(receipts[0].count).toBe("1");

    const denied = await rpc(userClient("borrower"), "notification_receipt_exists", {
      p_event_id: eventId,
    });
    expect(denied.error).not.toBeNull();

    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: loanId });
  });

  it("serves get_notification_event and ages unreceipted events into pending_notification_events", async () => {
    const ctx = loadContext();
    const listingId = await createListing();
    const requested = await rpc<{ loan_id: string; event_id: string }>(
      userClient("borrower"),
      "request_loan",
      { p_listing_id: listingId, p_start_date: todayPlus(1), p_end_date: todayPlus(2) },
    );
    const { loan_id: loanId, event_id: eventId } = requested.data!;

    // Single-event read returns the canonical payload.
    const single = await rpc<Record<string, unknown>>(serviceClient(), "get_notification_event", {
      p_event_id: eventId,
    });
    expect(single.error).toBeNull();
    expect(single.data).toMatchObject({
      event_id: eventId,
      loan_id: loanId,
      type: "requested",
      recipient_profile_id: ctx.users.lender.id,
    });

    const missing = await rpc(serviceClient(), "get_notification_event", {
      p_event_id: crypto.randomUUID(),
    });
    expect(missing.error?.message).toContain("Notification event not found");

    // Fresh events are younger than the 10-minute compensation threshold.
    const fresh = await rpc<Array<{ event_id: string }>>(serviceClient(), "pending_notification_events");
    expect(fresh.error).toBeNull();
    expect(fresh.data!.some((row) => row.event_id === eventId)).toBe(false);

    // Age the event past the threshold: it becomes retrievable for compensation.
    await pgQuery("update public.loan_events set created_at = now() - interval '15 minutes' where id = $1", [
      eventId,
    ]);
    const aged = await rpc<Array<{ event_id: string; created?: string }>>(
      serviceClient(),
      "pending_notification_events",
    );
    expect(aged.data!.some((row) => row.event_id === eventId)).toBe(true);

    // Once the receipt exists the event leaves the pending set again.
    await rpc(serviceClient(), "record_notification_receipt", {
      p_event_id: eventId,
      p_loan_id: loanId,
    });
    const receipted = await rpc<Array<{ event_id: string }>>(serviceClient(), "pending_notification_events");
    expect(receipted.data!.some((row) => row.event_id === eventId)).toBe(false);

    // p_limit bounds the result set and oldest events come first.
    const second = await rpc<{ loan_id: string; event_id: string }>(userClient("borrower2"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(5),
      p_end_date: todayPlus(6),
    });
    const third = await rpc<{ loan_id: string; event_id: string }>(userClient("outsider"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(10),
      p_end_date: todayPlus(11),
    });
    await pgQuery("update public.loan_events set created_at = now() - interval '20 minutes' where id = $1", [
      second.data!.event_id,
    ]);
    await pgQuery("update public.loan_events set created_at = now() - interval '15 minutes' where id = $1", [
      third.data!.event_id,
    ]);
    const limited = await rpc<Array<{ event_id: string }>>(serviceClient(), "pending_notification_events", {
      p_limit: 1,
    });
    expect(limited.data).toHaveLength(1);
    expect(limited.data![0].event_id).toBe(second.data!.event_id);

    // Cleanup: receipt the aged events and cancel the pending loans.
    for (const entry of [second.data!, third.data!]) {
      await rpc(serviceClient(), "record_notification_receipt", {
        p_event_id: entry.event_id,
        p_loan_id: entry.loan_id,
      });
    }
    await rpc(userClient("borrower2"), "cancel_loan", { p_loan_id: second.data!.loan_id });
    await rpc(userClient("outsider"), "cancel_loan", { p_loan_id: third.data!.loan_id });
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: loanId });
  });
});
