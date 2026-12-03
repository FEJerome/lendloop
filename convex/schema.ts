import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const loanStatus = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("returnRequested"),
  v.literal("rejected"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    clerkUserId: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
    displayName: v.string(),
    createdAt: v.number(),
  }).index("by_clerk_user_id", ["clerkUserId"]),

  listings: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.string(),
    condition: v.union(
      v.literal("new"),
      v.literal("like_new"),
      v.literal("good"),
      v.literal("well_used"),
    ),
    description: v.string(),
    status: v.union(v.literal("available"), v.literal("unavailable")),
    deletedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_status_category", ["status", "category"])
    .index("by_category", ["category"]),

  loans: defineTable({
    listingId: v.id("listings"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    lastReminderAt: v.optional(v.number()),
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_listing", ["listingId"])
    .index("by_listing_status", ["listingId", "status"])
    .index("by_status_end_date", ["status", "endDate"]),

  loanEvents: defineTable({
    loanId: v.id("loans"),
    actorId: v.id("users"),
    fromStatus: v.optional(loanStatus),
    toStatus: loanStatus,
    createdAt: v.number(),
  }).index("by_loan", ["loanId"]),

  appSettings: defineTable({
    key: v.literal("global"),
    overdueReminderMode: v.union(v.literal("daily"), v.literal("once")),
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  automationReceipts: defineTable({
    key: v.string(),
    workflowType: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder"),
    ),
    loanId: v.id("loans"),
    processedAt: v.number(),
    result: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"]),
});
