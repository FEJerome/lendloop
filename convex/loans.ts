import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireCurrentUser } from "./lib/auth";
import { validateLoanDates, findConflictingRequests } from "./lib/loanDates";
import { loanNotificationMessage, scheduleLoanNotification } from "./notifications";

async function loanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  actorId: Id<"users">,
  toStatus: Doc<"loanEvents">["toStatus"],
  fromStatus?: Doc<"loanEvents">["fromStatus"],
) {
  return await ctx.db.insert("loanEvents", {
    loanId,
    actorId,
    fromStatus,
    toStatus,
    createdAt: Date.now(),
  });
}

async function getLoan(ctx: MutationCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (!loan) throw new ConvexError("Loan not found");
  return loan;
}

function isParticipant(loan: Doc<"loans">, userId: Id<"users">) {
  return loan.borrowerId === userId || loan.lenderId === userId;
}

/**
 * Schedule the n8n notification for one loan lifecycle event. Delivery is
 * asynchronous and failures surface from the action, never inside the
 * mutation. The loanEvents row id doubles as the deterministic eventId.
 */
async function notifyLoanEvent(
  ctx: MutationCtx,
  args: {
    eventId: Id<"loanEvents">;
    loanId: Id<"loans">;
    listingId: Id<"listings">;
    type: Parameters<typeof loanNotificationMessage>[0];
    recipientId: Id<"users">;
    actorDisplayName: string;
  },
) {
  const [listing, recipient] = await Promise.all([
    ctx.db.get(args.listingId),
    ctx.db.get(args.recipientId),
  ]);
  const listingName = listing?.name ?? "Deleted listing";
  scheduleLoanNotification(ctx, {
    eventId: args.eventId,
    loanId: args.loanId,
    type: args.type,
    listingName,
    recipientDisplayName: recipient?.displayName ?? "Neighbor",
    message: loanNotificationMessage(args.type, listingName, args.actorDisplayName),
  });
}

async function restoreAvailabilityIfFree(
  ctx: MutationCtx,
  listingId: Id<"listings">,
): Promise<boolean> {
  const listing = await ctx.db.get(listingId);
  if (!listing || listing.deletedAt !== undefined) return false;
  const approvedLoans = await ctx.db
    .query("loans")
    .withIndex("by_listing_status", (q) => q.eq("listingId", listingId).eq("status", "approved"))
    .collect();
  if (approvedLoans.length > 0) return false;
  if (listing.status !== "available") {
    await ctx.db.patch(listingId, { status: "available" });
  }
  return true;
}

async function toLoanView(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  counterpartyId: Id<"users">,
) {
  const [listing, counterparty] = await Promise.all([
    ctx.db.get(loan.listingId),
    ctx.db.get(counterpartyId),
  ]);
  return {
    _id: loan._id,
    listingId: loan.listingId,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    listing: listing
      ? {
          _id: listing._id,
          name: listing.name,
          category: listing.category,
          condition: listing.condition,
          description: listing.description,
          status: listing.status,
        }
      : null,
    counterpartyName: counterparty?.displayName ?? "Neighbor",
  };
}

export const listBorrowing = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((loan) => toLoanView(ctx, loan, loan.lenderId)));
  },
});

export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((loan) => toLoanView(ctx, loan, loan.borrowerId)));
  },
});

export const request = mutation({
  args: {
    listingId: v.id("listings"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const dateError = validateLoanDates(args.startDate, args.endDate);
    if (dateError) throw new ConvexError(dateError);

    const listing = await ctx.db.get(args.listingId);
    if (!listing || listing.deletedAt !== undefined) {
      throw new ConvexError("Listing is not available for a new loan request");
    }
    if (listing.ownerId === user._id) {
      throw new ConvexError("You cannot request your own listing");
    }

    for (const status of ["requested", "approved", "returnRequested"] as const) {
      const existing = await ctx.db
        .query("loans")
        .withIndex("by_listing_status", (q) => q.eq("listingId", args.listingId).eq("status", status))
        .collect();
      if (existing.some((loan) => loan.borrowerId === user._id)) {
        throw new ConvexError(
          "You already have an active request or loan for this listing. Cancel or return it before requesting again.",
        );
      }
    }

    if (listing.status !== "available") {
      throw new ConvexError("Listing is not available for a new loan request");
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      listingId: listing._id,
      borrowerId: user._id,
      lenderId: listing.ownerId,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
      createdAt: now,
    });
    const eventId = await loanEvent(ctx, loanId, user._id, "requested");
    await notifyLoanEvent(ctx, {
      eventId,
      loanId,
      listingId: listing._id,
      type: "requested",
      recipientId: listing.ownerId,
      actorDisplayName: user.displayName,
    });
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    if (loan.lenderId !== user._id) {
      throw new ConvexError("Only the listing owner can approve this loan");
    }
    if (loan.status !== "requested") {
      throw new ConvexError("Only a requested loan can be approved");
    }
    const listing = await ctx.db.get(loan.listingId);
    if (!listing || listing.deletedAt !== undefined || listing.status !== "available") {
      throw new ConvexError("Listing is no longer available for approval");
    }

    const now = Date.now();
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_listing_status", (q) => q.eq("listingId", loan.listingId).eq("status", "requested"))
      .collect();
    const conflicting = findConflictingRequests(pending, loan);

    await ctx.db.patch(loan._id, { status: "approved", decidedAt: now });
    await ctx.db.patch(listing._id, { status: "unavailable" });
    const approvalEventId = await loanEvent(ctx, loan._id, user._id, "approved", "requested");
    await notifyLoanEvent(ctx, {
      eventId: approvalEventId,
      loanId: loan._id,
      listingId: loan.listingId,
      type: "approved",
      recipientId: loan.borrowerId,
      actorDisplayName: user.displayName,
    });
    for (const candidate of conflicting) {
      await ctx.db.patch(candidate._id, { status: "rejected", decidedAt: now });
      const rejectionEventId = await loanEvent(ctx, candidate._id, user._id, "rejected", "requested");
      await notifyLoanEvent(ctx, {
        eventId: rejectionEventId,
        loanId: candidate._id,
        listingId: candidate.listingId,
        type: "rejected",
        recipientId: candidate.borrowerId,
        actorDisplayName: user.displayName,
      });
    }
    return { loanId: loan._id, autoRejectedCount: conflicting.length };
  },
});

export const reject = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    if (loan.lenderId !== user._id) {
      throw new ConvexError("Only the listing owner can reject this loan");
    }
    if (loan.status !== "requested") {
      throw new ConvexError("Only a requested loan can be rejected");
    }

    await ctx.db.patch(loan._id, { status: "rejected", decidedAt: Date.now() });
    const eventId = await loanEvent(ctx, loan._id, user._id, "rejected", "requested");
    await notifyLoanEvent(ctx, {
      eventId,
      loanId: loan._id,
      listingId: loan.listingId,
      type: "rejected",
      recipientId: loan.borrowerId,
      actorDisplayName: user.displayName,
    });
    return loan._id;
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await getLoan(ctx, args.loanId);

    if (loan.status === "requested") {
      if (loan.borrowerId !== user._id) {
        throw new ConvexError("Only the borrower can cancel a pending loan");
      }
    } else if (loan.status === "approved") {
      if (!isParticipant(loan, user._id)) {
        throw new ConvexError("Only a loan participant can cancel an approved loan");
      }
    } else if (loan.status === "returnRequested") {
      if (!isParticipant(loan, user._id)) {
        throw new ConvexError("Only a loan participant can cancel a return-requested loan");
      }
    } else {
      throw new ConvexError("Only a requested, approved, or return-requested loan can be cancelled");
    }

    await ctx.db.patch(loan._id, { status: "cancelled" });
    const availabilityRestored = loan.status === "approved" || loan.status === "returnRequested"
      ? await restoreAvailabilityIfFree(ctx, loan.listingId)
      : null;
    const eventId = await loanEvent(ctx, loan._id, user._id, "cancelled", loan.status);
    await notifyLoanEvent(ctx, {
      eventId,
      loanId: loan._id,
      listingId: loan.listingId,
      type: "cancelled",
      recipientId: loan.borrowerId === user._id ? loan.lenderId : loan.borrowerId,
      actorDisplayName: user.displayName,
    });
    return { loanId: loan._id, availabilityRestored };
  },
});

export const requestReturn = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    if (loan.borrowerId !== user._id) {
      throw new ConvexError("Only the borrower can request a return");
    }
    if (loan.status !== "approved") {
      throw new ConvexError("Only an approved loan can be requested for return");
    }

    await ctx.db.patch(loan._id, { status: "returnRequested" });
    const eventId = await loanEvent(ctx, loan._id, user._id, "returnRequested", "approved");
    await notifyLoanEvent(ctx, {
      eventId,
      loanId: loan._id,
      listingId: loan.listingId,
      type: "returnRequested",
      recipientId: loan.lenderId,
      actorDisplayName: user.displayName,
    });
    return loan._id;
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    if (loan.lenderId !== user._id) {
      throw new ConvexError("Only the lender can mark this loan returned");
    }
    if (loan.status !== "approved") {
      throw new ConvexError("Only an approved loan can be marked returned");
    }

    await ctx.db.patch(loan._id, { status: "returned", returnedAt: Date.now() });
    const availabilityRestored = await restoreAvailabilityIfFree(ctx, loan.listingId);
    const eventId = await loanEvent(ctx, loan._id, user._id, "returned", "approved");
    await notifyLoanEvent(ctx, {
      eventId,
      loanId: loan._id,
      listingId: loan.listingId,
      type: "returned",
      recipientId: loan.borrowerId,
      actorDisplayName: user.displayName,
    });
    return { loanId: loan._id, availabilityRestored };
  },
});

export const confirmReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    if (loan.lenderId !== user._id) {
      throw new ConvexError("Only the lender can confirm this return");
    }
    if (loan.status !== "returnRequested") {
      throw new ConvexError("Only a return-requested loan can be confirmed");
    }

    await ctx.db.patch(loan._id, { status: "returned", returnedAt: Date.now() });
    const availabilityRestored = await restoreAvailabilityIfFree(ctx, loan.listingId);
    const eventId = await loanEvent(ctx, loan._id, user._id, "returned", "returnRequested");
    await notifyLoanEvent(ctx, {
      eventId,
      loanId: loan._id,
      listingId: loan.listingId,
      type: "returned",
      recipientId: loan.borrowerId,
      actorDisplayName: user.displayName,
    });
    return { loanId: loan._id, availabilityRestored };
  },
});
