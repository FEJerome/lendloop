/**
 * Browser-side data access: ordinary reads and non-loan mutations through the
 * user-scoped Supabase client (RLS-protected). Loan mutations deliberately do
 * NOT live here — they go through the Next.js server entry points in
 * src/app/api/loans/ so the server can dispatch notifications after commit
 * (docs/features/supabase-notification-contract.md section 1).
 *
 * Every function maps PostgREST/RPC errors to `Error(message)` so
 * src/lib/errors.ts humanError keeps surfacing the database's exact,
 * human-readable rejection reasons ("Only the listing owner can approve…").
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { PUBLIC_LISTING_COLUMNS } from "@/lib/database.types";
import {
  mapAdminLoanList,
  mapAdminListingList,
  mapAdminSettings,
  mapAdminUserList,
  mapLoanViewList,
  mapMyListingList,
  mapProfile,
  mapPublicListing,
  type AdminLoan,
  type AdminListing,
  type AdminSettings,
  type AdminUser,
  type LoanView,
  type MyListing,
  type Profile,
  type PublicListing,
} from "@/lib/loanViews";
import type { ToolCategory, ToolCondition } from "@/data/categories";

type Client = Pick<SupabaseClient, "rpc" | "from">;

function rethrow(error: { message?: string } | null, context: string): void {
  if (error) {
    throw new Error(error.message || `Unexpected database error in ${context}`);
  }
}

// --- Public shelf (anonymous-safe, six granted columns only) ---------------

export async function listPublicListings(
  client: Client,
  category?: ToolCategory,
): Promise<PublicListing[]> {
  let query = client
    .from("listings")
    .select(PUBLIC_LISTING_COLUMNS)
    .eq("status", "available")
    .is("deleted_at", null);
  if (category) query = query.eq("category", category);
  const { data, error } = await query;
  rethrow(error, "listPublicListings");
  // NOTE: created_at is deliberately not granted to anon/authenticated, so the
  // public shelf cannot be ordered newest-first at the permission layer; rows
  // render in the order PostgREST returns them.
  return (data ?? []).map(mapPublicListing);
}

// --- Current profile (null for anonymous / not-yet-provisioned callers) ----

export async function getMyProfile(client: Client): Promise<Profile | null> {
  const { data, error } = await client.rpc("get_my_profile");
  rethrow(error, "getMyProfile");
  return mapProfile(data);
}

// --- Workshop reads ---------------------------------------------------------

export async function listMyListings(client: Client): Promise<MyListing[]> {
  const { data, error } = await client.rpc("list_my_listings");
  rethrow(error, "listMyListings");
  return mapMyListingList(data);
}

export async function listMyBorrowing(client: Client): Promise<LoanView[]> {
  const { data, error } = await client.rpc("list_my_borrowing");
  rethrow(error, "listMyBorrowing");
  return mapLoanViewList(data);
}

export async function listIncomingRequests(client: Client): Promise<LoanView[]> {
  const { data, error } = await client.rpc("list_incoming_requests");
  rethrow(error, "listIncomingRequests");
  return mapLoanViewList(data);
}

// --- Listing creation (RPC; direct table writes are not granted) ------------

export async function createListing(
  client: Client,
  input: { name: string; category: ToolCategory; condition: ToolCondition; description: string },
): Promise<{ listingId: string }> {
  const { data, error } = await client.rpc("create_listing", {
    p_name: input.name,
    p_category: input.category,
    p_condition: input.condition,
    p_description: input.description,
  });
  rethrow(error, "createListing");
  const record = data as { listing_id?: unknown } | null;
  if (!record || typeof record.listing_id !== "string") {
    throw new Error("createListing: RPC result did not include listing_id");
  }
  return { listingId: record.listing_id };
}

// --- Admin reads/mutations (is_admin() enforced inside every RPC) -----------

export async function adminListLoans(client: Client): Promise<AdminLoan[]> {
  const { data, error } = await client.rpc("admin_list_loans");
  rethrow(error, "adminListLoans");
  return mapAdminLoanList(data);
}

export async function adminListListings(client: Client): Promise<AdminListing[]> {
  const { data, error } = await client.rpc("admin_list_listings");
  rethrow(error, "adminListListings");
  return mapAdminListingList(data);
}

export async function adminListUsers(client: Client): Promise<AdminUser[]> {
  const { data, error } = await client.rpc("admin_list_users");
  rethrow(error, "adminListUsers");
  return mapAdminUserList(data);
}

export async function adminGetSettings(client: Client): Promise<AdminSettings> {
  const { data, error } = await client.rpc("admin_get_settings");
  rethrow(error, "adminGetSettings");
  return mapAdminSettings(data);
}

export async function adminSoftDeleteListing(client: Client, listingId: string): Promise<void> {
  const { error } = await client.rpc("admin_soft_delete_listing", { p_listing_id: listingId });
  rethrow(error, "adminSoftDeleteListing");
}

export async function adminSetTrustedLender(client: Client, userId: string, trusted: boolean): Promise<void> {
  const { error } = await client.rpc("admin_set_trusted_lender", { p_user_id: userId, p_trusted: trusted });
  rethrow(error, "adminSetTrustedLender");
}

export async function adminSetOverdueReminderMode(
  client: Client,
  mode: "daily" | "once",
): Promise<AdminSettings> {
  const { data, error } = await client.rpc("admin_set_overdue_reminder_mode", { p_mode: mode });
  rethrow(error, "adminSetOverdueReminderMode");
  return mapAdminSettings(data);
}
