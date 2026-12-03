import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type AuthCtx = QueryCtx | MutationCtx;

export async function requireIdentity(ctx: AuthCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError("Not authenticated");
  }
  return identity;
}

export async function getCurrentUser(ctx: AuthCtx) {
  const identity = await requireIdentity(ctx);
  return await ctx.db
    .query("users")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
    .unique();
}

export async function requireCurrentUser(ctx: AuthCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) {
    throw new ConvexError("User profile is not initialized");
  }
  return user;
}

export async function requireAdmin(ctx: AuthCtx) {
  const user = await requireCurrentUser(ctx);
  if (user.role !== "admin") {
    throw new ConvexError("Admin access required");
  }
  return user;
}

export async function ensureCurrentUser(ctx: MutationCtx) {
  const identity = await requireIdentity(ctx);
  const existing = await getCurrentUser(ctx);
  const adminIds = (process.env.ADMIN_CLERK_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const role = adminIds.includes(identity.subject) ? "admin" : "user";
  const displayName = identity.name?.trim() || "Neighbor";

  if (existing) {
    if (existing.role !== role || existing.displayName !== displayName) {
      await ctx.db.patch(existing._id, { role, displayName });
    }
    return existing._id;
  }

  return await ctx.db.insert("users", {
    clerkUserId: identity.subject,
    role,
    trustedLender: false,
    displayName,
    createdAt: Date.now(),
  });
}
