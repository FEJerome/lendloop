import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";

export const listLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").collect();
    return await Promise.all(
      loans.map(async (loan) => {
        const [listing, borrower, lender] = await Promise.all([
          ctx.db.get(loan.listingId),
          ctx.db.get(loan.borrowerId),
          ctx.db.get(loan.lenderId),
        ]);
        // Explicit field whitelist: never expose clerkUserId or internal ids beyond loan/listing ids.
        return {
          _id: loan._id,
          listingId: loan.listingId,
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          createdAt: loan.createdAt,
          listingName: listing?.name ?? "Deleted listing",
          borrowerName: borrower?.displayName ?? "Neighbor",
          lenderName: lender?.displayName ?? "Neighbor",
        };
      }),
    );
  },
});

// Supporting read-only source for the contracted Listings admin section.
export const listListings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const listings = await ctx.db.query("listings").order("desc").collect();
    return await Promise.all(
      listings.map(async (listing) => {
        const owner = await ctx.db.get(listing.ownerId);
        return {
          _id: listing._id,
          name: listing.name,
          category: listing.category,
          condition: listing.condition,
          status: listing.status,
          deletedAt: listing.deletedAt,
          createdAt: listing.createdAt,
          ownerName: owner?.displayName ?? "Neighbor",
        };
      }),
    );
  },
});

// Supporting read-only source for the contracted Users admin section.
export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").collect();
    return users.map((user) => ({
      _id: user._id,
      displayName: user.displayName,
      role: user.role,
      trustedLender: user.trustedLender,
      createdAt: user.createdAt,
    }));
  },
});

export const softDeleteListing = mutation({
  args: { listingId: v.id("listings") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const listing = await ctx.db.get(args.listingId);
    if (!listing) {
      throw new ConvexError("Listing not found");
    }
    if (listing.deletedAt !== undefined) {
      // Idempotent: a repeat soft delete is a no-op.
      return listing._id;
    }
    await ctx.db.patch(args.listingId, { deletedAt: Date.now() });
    return listing._id;
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError("User not found");
    }
    if (target.trustedLender !== args.trusted) {
      await ctx.db.patch(args.userId, { trustedLender: args.trusted });
    }
    return target._id;
  },
});

export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const settings = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    if (!settings) {
      // Default policy without requiring a seed row or inserting one.
      return { overdueReminderMode: "daily" as const };
    }
    return { overdueReminderMode: settings.overdueReminderMode, updatedAt: settings.updatedAt };
  },
});

export const setOverdueReminderMode = mutation({
  args: { mode: v.union(v.literal("daily"), v.literal("once")) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const existing = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        overdueReminderMode: args.mode,
        updatedBy: admin._id,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("appSettings", {
        key: "global",
        overdueReminderMode: args.mode,
        updatedBy: admin._id,
        updatedAt: now,
      });
    }
    return { overdueReminderMode: args.mode, updatedAt: now };
  },
});
