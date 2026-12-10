import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getSupabaseEnv } from "./helpers/env";
import {
  anonClient,
  loadContext,
  pgQuery,
  rpc,
  todayPlus,
  userClient,
} from "./helpers/clients";

async function createListing(): Promise<string> {
  const result = await rpc<{ listing_id: string }>(userClient("lender"), "create_listing", {
    p_name: `Admin tool ${crypto.randomUUID().slice(0, 8)}`,
    p_category: "Kitchen",
    p_condition: "like_new",
    p_description: "A kitchen tool for admin tests.",
  });
  if (result.error || !result.data) throw new Error(`create_listing failed: ${result.error?.message}`);
  return result.data.listing_id;
}

async function roleOf(userId: string): Promise<string> {
  const rows = await pgQuery<{ role: string }>("select role from public.profiles where id = $1", [userId]);
  return rows[0].role;
}

describe("admin reads", () => {
  it("serves admin list views only to admins", async () => {
    const listingId = await createListing();
    const requested = await rpc<{ loan_id: string }>(userClient("borrower"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(2),
    });

    const loans = await rpc<Array<Record<string, unknown>>>(userClient("admin"), "admin_list_loans");
    expect(loans.error).toBeNull();
    const loanRow = loans.data!.find((row) => row.id === requested.data!.loan_id);
    expect(loanRow).toMatchObject({ status: "requested", listing_id: listingId });
    expect(loanRow).not.toHaveProperty("borrower_id");
    expect(loanRow).not.toHaveProperty("lender_id");

    const listings = await rpc<Array<Record<string, unknown>>>(userClient("admin"), "admin_list_listings");
    expect(listings.data!.some((row) => row.id === listingId)).toBe(true);

    const users = await rpc<Array<Record<string, unknown>>>(userClient("admin"), "admin_list_users");
    expect(users.data!.length).toBeGreaterThanOrEqual(5);

    for (const fn of ["admin_list_loans", "admin_list_listings", "admin_list_users"]) {
      const denied = await rpc(userClient("borrower"), fn);
      expect(denied.error?.message, `${fn} must reject non-admins`).toContain("Admin access required");
      const anon = await rpc(anonClient(), fn);
      expect(anon.error, `${fn} must not be executable by anon`).not.toBeNull();
    }

    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: requested.data!.loan_id });
  });
});

describe("admin actions", () => {
  it("soft-deletes listings idempotently and hides them from the public shelf", async () => {
    const listingId = await createListing();

    const first = await rpc<{ already_deleted: boolean }>(userClient("admin"), "admin_soft_delete_listing", {
      p_listing_id: listingId,
    });
    expect(first.error).toBeNull();
    expect(first.data!.already_deleted).toBe(false);

    const second = await rpc<{ already_deleted: boolean }>(userClient("admin"), "admin_soft_delete_listing", {
      p_listing_id: listingId,
    });
    expect(second.error).toBeNull();
    expect(second.data!.already_deleted).toBe(true);

    const denied = await rpc(userClient("borrower"), "admin_soft_delete_listing", {
      p_listing_id: listingId,
    });
    expect(denied.error?.message).toContain("Admin access required");

    const missing = await rpc(userClient("admin"), "admin_soft_delete_listing", {
      p_listing_id: crypto.randomUUID(),
    });
    expect(missing.error?.message).toContain("Listing not found");
  });

  it("toggles Trusted Lender only as an admin", async () => {
    const ctx = loadContext();
    const target = ctx.users.lender.id;

    const on = await rpc(userClient("admin"), "admin_set_trusted_lender", {
      p_user_id: target,
      p_trusted: true,
    });
    expect(on.error).toBeNull();
    let rows = await pgQuery<{ trusted_lender: boolean }>(
      "select trusted_lender from public.profiles where id = $1",
      [target],
    );
    expect(rows[0].trusted_lender).toBe(true);

    const off = await rpc(userClient("admin"), "admin_set_trusted_lender", {
      p_user_id: target,
      p_trusted: false,
    });
    expect(off.error).toBeNull();
    rows = await pgQuery("select trusted_lender from public.profiles where id = $1", [target]);
    expect(rows[0].trusted_lender).toBe(false);

    const denied = await rpc(userClient("borrower"), "admin_set_trusted_lender", {
      p_user_id: target,
      p_trusted: true,
    });
    expect(denied.error?.message).toContain("Admin access required");

    const missing = await rpc(userClient("admin"), "admin_set_trusted_lender", {
      p_user_id: crypto.randomUUID(),
      p_trusted: true,
    });
    expect(missing.error?.message).toContain("User not found");
  });

  it("defaults the overdue reminder policy to daily and persists admin changes", async () => {
    await pgQuery("delete from public.app_settings where key = 'global'");

    const initial = await rpc<{ overdue_reminder_mode: string }>(userClient("admin"), "admin_get_settings");
    expect(initial.error).toBeNull();
    expect(initial.data!.overdue_reminder_mode).toBe("daily");

    const setOnce = await rpc(userClient("admin"), "admin_set_overdue_reminder_mode", { p_mode: "once" });
    expect(setOnce.error).toBeNull();
    const afterOnce = await rpc<{ overdue_reminder_mode: string }>(userClient("admin"), "admin_get_settings");
    expect(afterOnce.data!.overdue_reminder_mode).toBe("once");

    const invalid = await rpc(userClient("admin"), "admin_set_overdue_reminder_mode", { p_mode: "hourly" });
    expect(invalid.error?.message).toContain("Invalid overdue reminder mode");

    const denied = await rpc(userClient("borrower"), "admin_set_overdue_reminder_mode", { p_mode: "once" });
    expect(denied.error?.message).toContain("Admin access required");

    // Restore the documented default.
    await rpc(userClient("admin"), "admin_set_overdue_reminder_mode", { p_mode: "daily" });
  });
});

describe("admin bootstrap script", () => {
  const scriptPath = path.join(process.cwd(), "scripts", "bootstrap-admin.mjs");

  function runBootstrap(allowlist: string) {
    const env = getSupabaseEnv();
    return execFileSync("node", [scriptPath], {
      encoding: "utf8",
      env: {
        ...process.env,
        SUPABASE_URL: env.url,
        SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
        ADMIN_SUPABASE_USER_IDS: allowlist,
      },
    });
  }

  it("syncs promote and demote from ADMIN_SUPABASE_USER_IDS", async () => {
    const ctx = loadContext();
    const originalAdmin = ctx.users.admin.id;
    const newAdmin = ctx.users.outsider.id;
    expect(await roleOf(originalAdmin)).toBe("admin");
    expect(await roleOf(newAdmin)).toBe("user");

    try {
      const promoteOut = runBootstrap(newAdmin);
      expect(promoteOut).toContain(`promoted ${newAdmin}`);
      expect(promoteOut).toContain(`demoted ${originalAdmin}`);
      expect(await roleOf(newAdmin)).toBe("admin");
      expect(await roleOf(originalAdmin)).toBe("user");

      // The promotion is real: the newly bootstrapped admin can use admin RPCs.
      const asNewAdmin = await rpc(userClient("outsider"), "admin_list_users");
      expect(asNewAdmin.error).toBeNull();
      const asDemoted = await rpc(userClient("admin"), "admin_list_users");
      expect(asDemoted.error?.message).toContain("Admin access required");
    } finally {
      runBootstrap(originalAdmin);
    }
    expect(await roleOf(originalAdmin)).toBe("admin");
    expect(await roleOf(newAdmin)).toBe("user");
  });

  it("rejects malformed UUIDs instead of touching the database", async () => {
    const env = getSupabaseEnv();
    let failed: { status: number | null; stderr: string } | null = null;
    try {
      execFileSync("node", [scriptPath], {
        encoding: "utf8",
        env: {
          ...process.env,
          SUPABASE_URL: env.url,
          SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey,
          ADMIN_SUPABASE_USER_IDS: "not-a-uuid",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      failed = error as { status: number | null; stderr: string };
    }
    expect(failed).not.toBeNull();
    expect(failed!.status).toBe(1);
    expect(failed!.stderr.toString()).toContain("malformed UUID");
  });
});
