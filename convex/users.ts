import { mutation, query } from "./_generated/server";
import { ensureCurrentUser, getCurrentUser } from "./lib/auth";

export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    return await ensureCurrentUser(ctx);
  },
});

export const current = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      role: user.role,
      trustedLender: user.trustedLender,
      displayName: user.displayName,
    };
  },
});
