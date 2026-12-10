import { describe, expect, it } from "vitest";
import {
  anonClient,
  loadContext,
  pgQuery,
  rpc,
  serviceClient,
  userClient,
} from "./helpers/clients";
import { getSupabaseEnv } from "./helpers/env";

describe("profiles auth trigger", () => {
  it("creates a profile row for a brand-new GoTrue signup, readable by that user's own JWT", async () => {
    const env = getSupabaseEnv();
    const email = `signup-${crypto.randomUUID()}@lendloop.test`;
    const client = anonClient();

    const signedUp = await client.auth.signUp({
      email,
      password: "lendloop-local-test-password",
      options: { data: { display_name: "Signup Casey" } },
    });
    expect(signedUp.error).toBeNull();
    const token = signedUp.data.session?.access_token;
    const userId = signedUp.data.user?.id;
    expect(token).toBeTruthy();
    expect(userId).toBeTruthy();

    // The profile exists immediately after signup: no ensure-profile call and
    // no lazy-creation window (semantic difference from the Convex version).
    const profiles = await pgQuery<{ role: string; trusted_lender: boolean; display_name: string }>(
      "select role, trusted_lender, display_name from public.profiles where id = $1",
      [userId],
    );
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({
      role: "user",
      trusted_lender: false,
      display_name: "Signup Casey",
    });

    // Real GoTrue JWT -> PostgREST chain: the new user can read their own row.
    const { createClient } = await import("@supabase/supabase-js");
    const asNewUser = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const own = await asNewUser
      .from("profiles")
      .select("id, role, trusted_lender, display_name, created_at");
    expect(own.error).toBeNull();
    expect(own.data).toHaveLength(1);
    expect(own.data?.[0].id).toBe(userId);

    const profile = await rpc(asNewUser, "get_my_profile");
    expect(profile.error).toBeNull();
    expect(profile.data).toMatchObject({
      role: "user",
      trusted_lender: false,
      display_name: "Signup Casey",
    });
  });

  it("ignores role/trusted_lender self-promotion attempts in signup metadata", async () => {
    const client = anonClient();
    const signedUp = await client.auth.signUp({
      email: `escalation-${crypto.randomUUID()}@lendloop.test`,
      password: "lendloop-local-test-password",
      options: { data: { display_name: "Sneaky", role: "admin", trusted_lender: true } },
    });
    expect(signedUp.error).toBeNull();

    const profiles = await pgQuery<{ role: string; trusted_lender: boolean }>(
      "select role, trusted_lender from public.profiles where id = $1",
      [signedUp.data.user?.id],
    );
    expect(profiles).toHaveLength(1);
    expect(profiles[0].role).toBe("user");
    expect(profiles[0].trusted_lender).toBe(false);
  });

  it("returns null from get_my_profile for anonymous callers (parity with users.current)", async () => {
    const result = await rpc(anonClient(), "get_my_profile");
    expect(result.error).toBeNull();
    expect(result.data).toBeNull();
  });

  it("denies direct profile inserts and role updates for signed-in users", async () => {
    const ctx = loadContext();
    const asBorrower = userClient("borrower");

    const insert = await asBorrower.from("profiles").insert({
      id: crypto.randomUUID(),
      role: "admin",
      trusted_lender: true,
      display_name: "Forged",
    });
    expect(insert.error).not.toBeNull();

    const escalate = await asBorrower
      .from("profiles")
      .update({ role: "admin", trusted_lender: true })
      .eq("id", ctx.users.borrower.id);
    expect(escalate.error).not.toBeNull();

    const still = await pgQuery<{ role: string; trusted_lender: boolean }>(
      "select role, trusted_lender from public.profiles where id = $1",
      [ctx.users.borrower.id],
    );
    expect(still[0]).toMatchObject({ role: "user", trusted_lender: false });
  });

  it("keeps other users' profile rows invisible to a signed-in non-admin", async () => {
    const ctx = loadContext();
    const asBorrower = userClient("borrower");
    const rows = await asBorrower
      .from("profiles")
      .select("id, role, trusted_lender, display_name, created_at")
      .eq("id", ctx.users.lender.id);
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([]);
  });

  it("lets the service role read profiles for server-side automation only", async () => {
    const rows = await serviceClient().from("profiles").select("id").limit(3);
    expect(rows.error).toBeNull();
    expect((rows.data ?? []).length).toBeGreaterThan(0);
  });
});
