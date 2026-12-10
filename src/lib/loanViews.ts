/**
 * Application-side view types and snake_case -> camelCase mapping for every
 * RPC/table payload the browser or the loan route handlers consume.
 *
 * The database returns snake_case jsonb (interface freeze 2026-12-10, see
 * docs/supabase-database.md); this module is the single mapping boundary.
 * Payloads that drift from the contract raise `ContractDriftError` loudly
 * instead of being silently coerced — the same posture the automation slice
 * takes for malformed pending-notification rows.
 */

import type { LoanNotificationPayload, LoanNotificationType } from "@/lib/automation/notificationPayload";
import { LOAN_NOTIFICATION_TYPES, isLoanNotificationPayload } from "@/lib/automation/notificationPayload";
import type {
  ListingCondition,
  ListingStatus,
  LoanStatus,
  OverdueReminderMode,
  ProfileRole,
} from "@/lib/database.types";

export class ContractDriftError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractDriftError";
  }
}

function fail(context: string, detail: string): never {
  throw new ContractDriftError(`${context}: ${detail}`);
}

function asRecord(value: unknown, context: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(context, "expected an object");
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, context: string, field: string): string {
  if (typeof value !== "string") fail(context, `${field} must be a string`);
  return value as string;
}

function asBoolean(value: unknown, context: string, field: string): boolean {
  if (typeof value !== "boolean") fail(context, `${field} must be a boolean`);
  return value as boolean;
}

function asNullableString(value: unknown, context: string, field: string): string | null {
  if (value !== null && typeof value !== "string") fail(context, `${field} must be a string or null`);
  return value as string | null;
}

function asEnum<T extends string>(
  value: unknown,
  context: string,
  field: string,
  allowed: readonly T[],
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    fail(context, `${field} must be one of ${allowed.join("/")}`);
  }
  return value as T;
}

const LISTING_CONDITIONS: readonly ListingCondition[] = ["new", "like_new", "good", "well_used"];
const LISTING_STATUSES: readonly ListingStatus[] = ["available", "unavailable"];
export const LOAN_STATUSES: readonly LoanStatus[] = [
  "requested",
  "approved",
  "returnRequested",
  "rejected",
  "cancelled",
  "returned",
];

// ---------------------------------------------------------------------------
// Profiles (get_my_profile)
// ---------------------------------------------------------------------------

export type Profile = {
  role: ProfileRole;
  trustedLender: boolean;
  displayName: string;
};

/** `get_my_profile` returns null for anonymous callers and missing profiles. */
export function mapProfile(payload: unknown): Profile | null {
  if (payload === null) return null;
  const record = asRecord(payload, "get_my_profile");
  return {
    role: asEnum(record.role, "get_my_profile", "role", ["admin", "user"] as const),
    trustedLender: asBoolean(record.trusted_lender, "get_my_profile", "trusted_lender"),
    displayName: asString(record.display_name, "get_my_profile", "display_name"),
  };
}

// ---------------------------------------------------------------------------
// Public shelf (direct table select of the six granted columns)
// ---------------------------------------------------------------------------

export type PublicListing = {
  id: string;
  name: string;
  category: string;
  condition: ListingCondition;
  description: string;
  status: ListingStatus;
};

export const PUBLIC_LISTING_KEYS = ["category", "condition", "description", "id", "name", "status"] as const;

export function mapPublicListing(row: unknown): PublicListing {
  const record = asRecord(row, "public listings");
  const keys = Object.keys(record).sort();
  if (keys.join(",") !== [...PUBLIC_LISTING_KEYS].join(",")) {
    fail("public listings", `response fields drifted: ${keys.join(",")}`);
  }
  return {
    id: asString(record.id, "public listings", "id"),
    name: asString(record.name, "public listings", "name"),
    category: asString(record.category, "public listings", "category"),
    condition: asEnum(record.condition, "public listings", "condition", LISTING_CONDITIONS),
    description: asString(record.description, "public listings", "description"),
    status: asEnum(record.status, "public listings", "status", LISTING_STATUSES),
  };
}

// ---------------------------------------------------------------------------
// Own listings (list_my_listings)
// ---------------------------------------------------------------------------

export type MyListing = PublicListing & {
  ownerId: string;
  deletedAt: string | null;
  createdAt: string;
};

export function mapMyListing(row: unknown): MyListing {
  const record = asRecord(row, "list_my_listings");
  return {
    id: asString(record.id, "list_my_listings", "id"),
    ownerId: asString(record.owner_id, "list_my_listings", "owner_id"),
    name: asString(record.name, "list_my_listings", "name"),
    category: asString(record.category, "list_my_listings", "category"),
    condition: asEnum(record.condition, "list_my_listings", "condition", LISTING_CONDITIONS),
    description: asString(record.description, "list_my_listings", "description"),
    status: asEnum(record.status, "list_my_listings", "status", LISTING_STATUSES),
    deletedAt: asNullableString(record.deleted_at, "list_my_listings", "deleted_at"),
    createdAt: asString(record.created_at, "list_my_listings", "created_at"),
  };
}

// ---------------------------------------------------------------------------
// Participant loan views (list_my_borrowing / list_incoming_requests)
// ---------------------------------------------------------------------------

export type LoanView = {
  id: string;
  listingId: string;
  startDate: string;
  endDate: string;
  status: LoanStatus;
  listing: PublicListing | null;
  counterpartyName: string;
};

export function mapLoanView(row: unknown): LoanView {
  const record = asRecord(row, "loan view");
  const listing = record.listing === null
    ? null
    : (() => {
        const raw = asRecord(record.listing, "loan view.listing");
        return {
          id: asString(raw.id, "loan view.listing", "id"),
          name: asString(raw.name, "loan view.listing", "name"),
          category: asString(raw.category, "loan view.listing", "category"),
          condition: asEnum(raw.condition, "loan view.listing", "condition", LISTING_CONDITIONS),
          description: asString(raw.description, "loan view.listing", "description"),
          status: asEnum(raw.status, "loan view.listing", "status", LISTING_STATUSES),
        };
      })();
  return {
    id: asString(record.id, "loan view", "id"),
    listingId: asString(record.listing_id, "loan view", "listing_id"),
    startDate: asString(record.start_date, "loan view", "start_date"),
    endDate: asString(record.end_date, "loan view", "end_date"),
    status: asEnum(record.status, "loan view", "status", LOAN_STATUSES),
    listing,
    counterpartyName: asString(record.counterparty_name, "loan view", "counterparty_name"),
  };
}

export function mapLoanViewList(payload: unknown): LoanView[] {
  if (!Array.isArray(payload)) fail("loan view list", "expected an array");
  return payload.map(mapLoanView);
}

// ---------------------------------------------------------------------------
// Admin views
// ---------------------------------------------------------------------------

export type AdminLoan = {
  id: string;
  listingId: string;
  startDate: string;
  endDate: string;
  status: LoanStatus;
  createdAt: string;
  listingName: string;
  borrowerName: string;
  lenderName: string;
};

export function mapAdminLoan(row: unknown): AdminLoan {
  const record = asRecord(row, "admin_list_loans");
  return {
    id: asString(record.id, "admin_list_loans", "id"),
    listingId: asString(record.listing_id, "admin_list_loans", "listing_id"),
    startDate: asString(record.start_date, "admin_list_loans", "start_date"),
    endDate: asString(record.end_date, "admin_list_loans", "end_date"),
    status: asEnum(record.status, "admin_list_loans", "status", LOAN_STATUSES),
    createdAt: asString(record.created_at, "admin_list_loans", "created_at"),
    listingName: asString(record.listing_name, "admin_list_loans", "listing_name"),
    borrowerName: asString(record.borrower_name, "admin_list_loans", "borrower_name"),
    lenderName: asString(record.lender_name, "admin_list_loans", "lender_name"),
  };
}

export type AdminListing = {
  id: string;
  name: string;
  category: string;
  condition: ListingCondition;
  status: ListingStatus;
  deletedAt: string | null;
  createdAt: string;
  ownerName: string;
};

export function mapAdminListing(row: unknown): AdminListing {
  const record = asRecord(row, "admin_list_listings");
  return {
    id: asString(record.id, "admin_list_listings", "id"),
    name: asString(record.name, "admin_list_listings", "name"),
    category: asString(record.category, "admin_list_listings", "category"),
    condition: asEnum(record.condition, "admin_list_listings", "condition", LISTING_CONDITIONS),
    status: asEnum(record.status, "admin_list_listings", "status", LISTING_STATUSES),
    deletedAt: asNullableString(record.deleted_at, "admin_list_listings", "deleted_at"),
    createdAt: asString(record.created_at, "admin_list_listings", "created_at"),
    ownerName: asString(record.owner_name, "admin_list_listings", "owner_name"),
  };
}

export type AdminUser = {
  id: string;
  displayName: string;
  role: ProfileRole;
  trustedLender: boolean;
  createdAt: string;
};

export function mapAdminUser(row: unknown): AdminUser {
  const record = asRecord(row, "admin_list_users");
  return {
    id: asString(record.id, "admin_list_users", "id"),
    displayName: asString(record.display_name, "admin_list_users", "display_name"),
    role: asEnum(record.role, "admin_list_users", "role", ["admin", "user"] as const),
    trustedLender: asBoolean(record.trusted_lender, "admin_list_users", "trusted_lender"),
    createdAt: asString(record.created_at, "admin_list_users", "created_at"),
  };
}

export type AdminSettings = {
  overdueReminderMode: OverdueReminderMode;
  updatedAt?: string;
};

export function mapAdminSettings(payload: unknown): AdminSettings {
  const record = asRecord(payload, "admin_get_settings");
  const settings: AdminSettings = {
    overdueReminderMode: asEnum(
      record.overdue_reminder_mode,
      "admin_get_settings",
      "overdue_reminder_mode",
      ["daily", "once"] as const,
    ),
  };
  if (record.updated_at !== undefined) {
    settings.updatedAt = asString(record.updated_at, "admin_get_settings", "updated_at");
  }
  return settings;
}

function mapArray<T>(payload: unknown, context: string, mapper: (row: unknown) => T): T[] {
  if (!Array.isArray(payload)) fail(context, "expected an array");
  return payload.map(mapper);
}

export const mapAdminLoanList = (payload: unknown): AdminLoan[] => mapArray(payload, "admin_list_loans", mapAdminLoan);
export const mapAdminListingList = (payload: unknown): AdminListing[] => mapArray(payload, "admin_list_listings", mapAdminListing);
export const mapAdminUserList = (payload: unknown): AdminUser[] => mapArray(payload, "admin_list_users", mapAdminUser);
export const mapMyListingList = (payload: unknown): MyListing[] => mapArray(payload, "list_my_listings", mapMyListing);

// ---------------------------------------------------------------------------
// Loan mutation results (request_loan / approve_loan / ... RPC jsonb)
// ---------------------------------------------------------------------------

/**
 * One notification embedded in a mutation result. snake_case on the wire
 * from the RPC; mapped here to the canonical camelCase dispatch payload
 * (src/lib/automation/notificationPayload.ts).
 */
export function mapRpcNotification(value: unknown): LoanNotificationPayload {
  const record = asRecord(value, "loan notification");
  const payload = {
    eventId: asString(record.event_id, "loan notification", "event_id"),
    loanId: asString(record.loan_id, "loan notification", "loan_id"),
    type: asEnum<LoanNotificationType>(record.type, "loan notification", "type", LOAN_NOTIFICATION_TYPES),
    listingName: asString(record.listing_name, "loan notification", "listing_name"),
    recipientDisplayName: asString(record.recipient_display_name, "loan notification", "recipient_display_name"),
    message: asString(record.message, "loan notification", "message"),
  };
  // Double-check against the shared structural guard so a drift between this
  // mapper and the canonical wire type fails loudly at the boundary.
  if (!isLoanNotificationPayload(payload)) {
    fail("loan notification", "mapped payload does not satisfy the canonical wire shape");
  }
  return payload;
}

export type LoanMutationResult = {
  loanId: string;
  eventId: string;
  notifications: LoanNotificationPayload[];
  /** approve_loan only: how many conflicting pending requests were auto-rejected. */
  autoRejectedCount?: number;
  /**
   * cancel/mark_returned/confirm_returned only: whether the listing became
   * available again. JSON null (pending-request cancel) maps to null.
   */
  availabilityRestored?: boolean | null;
};

/**
 * Map any loan-mutation RPC result. Every mutation returns
 * `{ loan_id, event_id, notification }`; approve adds
 * `auto_rejected_count`/`auto_rejections`; cancel/return add
 * `availability_restored`.
 */
export function mapLoanMutationResult(payload: unknown): LoanMutationResult {
  const record = asRecord(payload, "loan mutation result");
  const result: LoanMutationResult = {
    loanId: asString(record.loan_id, "loan mutation result", "loan_id"),
    eventId: asString(record.event_id, "loan mutation result", "event_id"),
    notifications: [mapRpcNotification(record.notification)],
  };
  if (record.auto_rejected_count !== undefined) {
    if (typeof record.auto_rejected_count !== "number") {
      fail("loan mutation result", "auto_rejected_count must be a number");
    }
    result.autoRejectedCount = record.auto_rejected_count;
    if (!Array.isArray(record.auto_rejections)) {
      fail("loan mutation result", "auto_rejections must be an array when auto_rejected_count is present");
    }
    for (const rejection of record.auto_rejections) {
      const rejectionRecord = asRecord(rejection, "loan mutation auto_rejections");
      result.notifications.push(mapRpcNotification(rejectionRecord.notification));
    }
  }
  if (record.availability_restored !== undefined) {
    if (record.availability_restored !== null && typeof record.availability_restored !== "boolean") {
      fail("loan mutation result", "availability_restored must be a boolean or null");
    }
    result.availabilityRestored = record.availability_restored;
  }
  return result;
}
