/**
 * Database-facing row types for the Supabase/PostgreSQL implementation.
 *
 * Hand-maintained against docs/supabase-database.md (database slice). The
 * canonical regeneration target is `supabase gen types typescript --local`
 * once the database and frontend branches are merged; until then this file
 * is the frontend's single source of truth for column names and shapes.
 *
 * All persisted columns are snake_case; the mapping helpers in
 * src/lib/loanViews.ts convert them to the application's camelCase shapes.
 */

export type ProfileRole = "admin" | "user";

export type ProfileRow = {
  id: string;
  role: ProfileRole;
  trusted_lender: boolean;
  display_name: string;
  created_at: string;
};

export type ListingCondition = "new" | "like_new" | "good" | "well_used";
export type ListingStatus = "available" | "unavailable";

export type ListingRow = {
  id: string;
  owner_id: string;
  name: string;
  category: string;
  condition: ListingCondition;
  description: string;
  status: ListingStatus;
  deleted_at: string | null;
  created_at: string;
};

/**
 * The exact six columns granted to anon/authenticated on public.listings.
 * The public shelf select MUST name these explicitly: `select=*` and any
 * private column (owner_id, deleted_at, created_at) fail at the permission
 * layer. Keep in sync with the listings_public_read grant in the database
 * slice migrations.
 */
export const PUBLIC_LISTING_COLUMNS = "id, name, category, condition, description, status" as const;

export type PublicListingRow = Pick<
  ListingRow,
  "id" | "name" | "category" | "condition" | "description" | "status"
>;

export type LoanStatus =
  | "requested"
  | "approved"
  | "returnRequested"
  | "rejected"
  | "cancelled"
  | "returned";

export type LoanRow = {
  id: string;
  listing_id: string;
  borrower_id: string;
  lender_id: string;
  start_date: string;
  end_date: string;
  status: LoanStatus;
  created_at: string;
  decided_at: string | null;
  returned_at: string | null;
  last_reminder_at: string | null;
};

export type OverdueReminderMode = "daily" | "once";
