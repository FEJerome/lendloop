import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ensureCurrentUser, requireCurrentUser } from "./lib/auth";

const category = v.union(
  v.literal("DIY & repair"),
  v.literal("Garden"),
  v.literal("Kitchen"),
  v.literal("Outdoor"),
);

const condition = v.union(
  v.literal("new"),
  v.literal("like_new"),
  v.literal("good"),
  v.literal("well_used"),
);

export const listPublic = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const listings = await ctx.db
      .query("listings")
      .withIndex("by_status_category", (q) => q.eq("status", "available"))
      .order("desc")
      .collect();

    return listings
      .filter((listing) => listing.deletedAt === undefined)
      .filter((listing) => !args.category || listing.category === args.category)
      .map((listing) => ({
        _id: listing._id,
        name: listing.name,
        category: listing.category,
        condition: listing.condition,
        description: listing.description,
        status: listing.status,
      }));
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    return await ctx.db
      .query("listings")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category,
    condition,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await ensureCurrentUser(ctx);
    const name = args.name.trim();
    const description = args.description.trim();

    if (name.length < 2 || name.length > 80) {
      throw new Error("Tool name must be between 2 and 80 characters");
    }
    if (description.length < 10 || description.length > 300) {
      throw new Error("Description must be between 10 and 300 characters");
    }

    return await ctx.db.insert("listings", {
      ownerId: userId,
      name,
      category: args.category,
      condition: args.condition,
      description,
      status: "available",
      createdAt: Date.now(),
    });
  },
});
