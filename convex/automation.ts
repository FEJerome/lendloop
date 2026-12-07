import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { todayUtc } from "./lib/loanDates";

const UTC_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type OverdueLoanView = {
  loanId: Doc<"loans">["_id"];
  listingName: string;
  borrowerDisplayName: string;
  lenderDisplayName: string;
  endDate: string;
  lastReminderAt?: number;
};

/**
 * Signed-read source for the n8n overdue workflow. Overdue = still borrowed
 * (approved or returnRequested) with endDate before today (UTC), computed at
 * read time. Soft-deleted listings are still reported with a fallback name.
 * The settings singleton supplies the mode; a missing row defaults to daily.
 */
export const overdueDigest = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    const mode = settings?.overdueReminderMode ?? ("daily" as const);

    const today = todayUtc();
    const stillBorrowed: Doc<"loans">[] = [];
    for (const status of ["approved", "returnRequested"] as const) {
      const loans = await ctx.db
        .query("loans")
        .withIndex("by_status_end_date", (q) => q.eq("status", status).lt("endDate", today))
        .collect();
      stillBorrowed.push(...loans);
    }
    stillBorrowed.sort((a, b) =>
      a.endDate === b.endDate ? (a._id < b._id ? -1 : 1) : a.endDate < b.endDate ? -1 : 1,
    );

    const overdue: OverdueLoanView[] = await Promise.all(
      stillBorrowed.map(async (loan) => {
        const [listing, borrower, lender] = await Promise.all([
          ctx.db.get(loan.listingId),
          ctx.db.get(loan.borrowerId),
          ctx.db.get(loan.lenderId),
        ]);
        return {
          loanId: loan._id,
          listingName: listing?.name ?? "Deleted listing",
          borrowerDisplayName: borrower?.displayName ?? "Neighbor",
          lenderDisplayName: lender?.displayName ?? "Neighbor",
          endDate: loan.endDate,
          lastReminderAt: loan.lastReminderAt,
        };
      }),
    );

    return { mode, now: Date.now(), overdue };
  },
});

/**
 * Idempotent write-back for one overdue reminder. The receipt key
 * `overdue:{loanId}:{utcDate}` is the dedupe guard; a repeat delivery is a
 * no-op success and never moves lastReminderAt twice.
 */
export const recordReminderReceipt = internalMutation({
  args: {
    loanId: v.id("loans"),
    utcDate: v.string(),
    result: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!UTC_DATE_PATTERN.test(args.utcDate)) {
      throw new ConvexError("utcDate must be a YYYY-MM-DD date");
    }
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError("Loan not found");
    }
    const key = `overdue:${args.loanId}:${args.utcDate}`;
    const existing = await ctx.db
      .query("automationReceipts")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (existing !== null) {
      // Idempotent no-op: a repeated delivery of the same key changes nothing.
      return { key, inserted: false as const, receiptId: existing._id };
    }
    const processedAt = Date.now();
    const receiptId = await ctx.db.insert("automationReceipts", {
      key,
      workflowType: "overdue_reminder",
      loanId: args.loanId,
      processedAt,
      result: args.result,
    });
    await ctx.db.patch(args.loanId, { lastReminderAt: processedAt });
    return { key, inserted: true as const, receiptId };
  },
});

/**
 * Signed-read support for n8n replay handling. The webhook skips a duplicate
 * mock-log append when this key already exists, but still posts the receipt so
 * the normal idempotent write-back returns inserted:false.
 */
export const notificationReceiptExists = internalQuery({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    const receipt = await ctx.db
      .query("automationReceipts")
      .withIndex("by_key", (q) => q.eq("key", `notify:${args.eventId}`))
      .unique();
    return { exists: receipt !== null };
  },
});

/**
 * Idempotent write-back for one request-notification delivery. The receipt
 * key `notify:{eventId}` makes webhook replays and n8n retries no-ops.
 */
export const recordNotificationReceipt = internalMutation({
  args: {
    eventId: v.string(),
    loanId: v.id("loans"),
    result: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError("Loan not found");
    }
    const key = `notify:${args.eventId}`;
    const existing = await ctx.db
      .query("automationReceipts")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (existing) {
      // Idempotent no-op: the notification effect was already recorded.
      return { key, inserted: false as const, receiptId: existing._id };
    }
    const receiptId = await ctx.db.insert("automationReceipts", {
      key,
      workflowType: "request_notification",
      loanId: args.loanId,
      processedAt: Date.now(),
      result: args.result,
    });
    return { key, inserted: true as const, receiptId };
  },
});
