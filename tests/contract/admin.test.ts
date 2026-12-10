import { describe, expect, it } from "vitest";
import {
  adminGetSettings,
  adminListListings,
  adminListLoans,
  adminListUsers,
  adminSetOverdueReminderMode,
  adminSetTrustedLender,
  adminSoftDeleteListing,
} from "@/lib/queries";
import { createFakeRpcClient } from "../helpers/supabaseFake";

describe("ADMIN read mappings", () => {
  it("ADMIN-LOANS-01 maps admin loan rows with both party names", async () => {
    const client = createFakeRpcClient({
      admin_list_loans: () => ({
        data: [{
          id: "loan-1",
          listing_id: "listing-1",
          start_date: "2026-12-20",
          end_date: "2026-12-21",
          status: "requested",
          created_at: "2026-12-10T00:00:00.000Z",
          listing_name: "Garden rake",
          borrower_name: "Bob Example",
          lender_name: "Alice Example",
        }],
      }),
    });

    const rows = await adminListLoans(client as never);

    expect(client.calls).toEqual([{ fn: "admin_list_loans", args: undefined }]);
    expect(rows[0]).toEqual({
      id: "loan-1",
      listingId: "listing-1",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
      status: "requested",
      createdAt: "2026-12-10T00:00:00.000Z",
      listingName: "Garden rake",
      borrowerName: "Bob Example",
      lenderName: "Alice Example",
    });
    expect(JSON.stringify(rows), "An auth user id leaked into the admin loan view").not.toContain("owner_id");
  });

  it("ADMIN-LISTINGS-01 maps deleted_at to deletedAt preserving the null distinction", async () => {
    const client = createFakeRpcClient({
      admin_list_listings: () => ({
        data: [{
          id: "listing-1",
          name: "Cordless drill",
          category: "DIY & repair",
          condition: "good",
          status: "unavailable",
          deleted_at: "2026-12-09T00:00:00.000Z",
          created_at: "2026-12-01T00:00:00.000Z",
          owner_name: "Alice Example",
        }],
      }),
    });

    const rows = await adminListListings(client as never);
    expect(rows[0].deletedAt).toBe("2026-12-09T00:00:00.000Z");
    expect(rows[0].ownerName).toBe("Alice Example");
  });

  it("ADMIN-USERS-01 maps role and trusted_lender flags", async () => {
    const client = createFakeRpcClient({
      admin_list_users: () => ({
        data: [{
          id: "user-1",
          display_name: "Alice Example",
          role: "admin",
          trusted_lender: true,
          created_at: "2026-12-01T00:00:00.000Z",
        }],
      }),
    });

    const rows = await adminListUsers(client as never);
    expect(rows[0]).toMatchObject({ role: "admin", trustedLender: true, displayName: "Alice Example" });
  });
});

describe("ADMIN mutation wrappers", () => {
  it("ADMIN-DEL-01 sends the listing id and propagates 'Listing not found' verbatim", async () => {
    const ok = createFakeRpcClient({
      admin_soft_delete_listing: () => ({ data: { listing_id: "listing-1", already_deleted: false } }),
    });
    await adminSoftDeleteListing(ok as never, "listing-1");
    expect(ok.calls).toEqual([{ fn: "admin_soft_delete_listing", args: { p_listing_id: "listing-1" } }]);

    const missing = createFakeRpcClient({
      admin_soft_delete_listing: () => ({ error: { message: "Listing not found" } }),
    });
    await expect(adminSoftDeleteListing(missing as never, "ghost")).rejects.toThrow("Listing not found");
  });

  it("ADMIN-TRUST-01 sends user id + flag and propagates 'User not found' verbatim", async () => {
    const ok = createFakeRpcClient({
      admin_set_trusted_lender: () => ({ data: { user_id: "user-1", trusted_lender: true } }),
    });
    await adminSetTrustedLender(ok as never, "user-1", true);
    expect(ok.calls).toEqual([{ fn: "admin_set_trusted_lender", args: { p_user_id: "user-1", p_trusted: true } }]);

    const missing = createFakeRpcClient({
      admin_set_trusted_lender: () => ({ error: { message: "User not found" } }),
    });
    await expect(adminSetTrustedLender(missing as never, "ghost", true)).rejects.toThrow("User not found");
  });

  it("ADMIN-SET-01 maps the settings default and the updated payload", async () => {
    const defaults = createFakeRpcClient({
      admin_get_settings: () => ({ data: { overdue_reminder_mode: "daily" } }),
    });
    expect(await adminGetSettings(defaults as never)).toEqual({ overdueReminderMode: "daily" });

    const writer = createFakeRpcClient({
      admin_set_overdue_reminder_mode: () => ({
        data: { overdue_reminder_mode: "once", updated_at: "2026-12-10T00:00:00.000Z" },
      }),
    });
    const written = await adminSetOverdueReminderMode(writer as never, "once");
    expect(writer.calls).toEqual([{ fn: "admin_set_overdue_reminder_mode", args: { p_mode: "once" } }]);
    expect(written).toEqual({ overdueReminderMode: "once", updatedAt: "2026-12-10T00:00:00.000Z" });
  });

  it("ADMIN-AUTH intent: the 'Admin access required' rejection reaches the UI verbatim", async () => {
    const denied = createFakeRpcClient({
      admin_list_loans: () => ({ error: { message: "Admin access required", code: "42501" } }),
    });
    await expect(adminListLoans(denied as never)).rejects.toThrow("Admin access required");
  });
});
