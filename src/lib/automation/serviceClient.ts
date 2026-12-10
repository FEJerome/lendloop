/**
 * The repository's single service-role client factory.
 *
 * The service-role key is used ONLY inside HMAC-verified /api/automation/*
 * route handlers, and only after the request signature has been verified.
 * It never reaches the browser, never uses a NEXT_PUBLIC_ variable, and
 * never bypasses RLS for ordinary user actions (those use the user-scoped
 * client owned by the application slice).
 *
 * The client talks to the local Supabase PostgREST RPC surface over plain
 * fetch, so this slice adds no package dependency; the interface below is
 * the integration contract with the database slice (see
 * docs/automation-supabase.md). All functions are service-role-only in the
 * database; this key is what authorizes them.
 */

import type { LoanNotificationPayload } from "./notificationPayload";
import { notificationFromDatabase } from "./notificationPayload";

/** Minimal env shape; `process.env` is assignable to it. */
export type AutomationEnv = Record<string, string | undefined>;

export type OverdueReminderMode = "daily" | "once";

export type OverdueLoanView = {
  loanId: string;
  listingName: string;
  borrowerDisplayName: string;
  lenderDisplayName: string;
  endDate: string;
  lastReminderAt?: number;
};

export type OverdueDigest = {
  mode: OverdueReminderMode;
  now: number;
  overdue: OverdueLoanView[];
};

export type ReceiptWriteResult = {
  key: string;
  inserted: boolean;
  receiptId: string;
};

/** Raised when SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured. */
export class AutomationConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AutomationConfigError";
  }
}

/** Raised when the database reports a deterministic "no such loan" (maps to HTTP 400). */
export class UnknownLoanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnknownLoanError";
  }
}

/** Raised for any other RPC/PostgREST failure (maps to HTTP 500). */
export class AutomationRpcError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "AutomationRpcError";
    this.status = status;
    this.code = code;
  }
}

export type AutomationServiceClient = {
  /** Policy snapshot plus every still-borrowed loan past its endDate. */
  getOverdueDigest(): Promise<OverdueDigest>;
  /** Idempotent write-back of receipt key `overdue:{loanId}:{utcDate}`. */
  recordReminderReceipt(args: {
    loanId: string;
    utcDate: string;
    result?: string;
  }): Promise<ReceiptWriteResult>;
  /** Existence precheck for receipt key `notify:{eventId}` (replay dedupe). */
  notificationReceiptExists(eventId: string): Promise<{ exists: boolean }>;
  /** Idempotent write-back of receipt key `notify:{eventId}`. */
  recordNotificationReceipt(args: {
    eventId: string;
    loanId: string;
    result?: string;
  }): Promise<ReceiptWriteResult>;
  /**
   * Committed notification events without a `notify:{eventId}` receipt,
   * oldest first, excluding events younger than `olderThanMs` (the database
   * applies the exclusion; the route fixes it at ten minutes).
   */
  listPendingNotifications(args: {
    olderThanMs: number;
    limit: number;
  }): Promise<{ notifications: LoanNotificationPayload[] }>;
};

type PostgrestErrorBody = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function malformedDatabaseResult(message: string): AutomationRpcError {
  return new AutomationRpcError(message, 200);
}

function receiptFromDatabase(value: unknown): ReceiptWriteResult {
  if (typeof value !== "object" || value === null) {
    throw malformedDatabaseResult("automation RPC returned a malformed receipt");
  }
  const receipt = value as Record<string, unknown>;
  if (
    typeof receipt.key !== "string" ||
    typeof receipt.inserted !== "boolean" ||
    typeof receipt.receipt_id !== "string"
  ) {
    throw malformedDatabaseResult("automation RPC returned a malformed receipt");
  }
  return { key: receipt.key, inserted: receipt.inserted, receiptId: receipt.receipt_id };
}

function timestampFromDatabase(value: unknown, field: string): number {
  const timestamp = typeof value === "number" ? value : Date.parse(String(value));
  if (!Number.isFinite(timestamp)) {
    throw malformedDatabaseResult(`automation RPC returned an invalid ${field}`);
  }
  return timestamp;
}

function overdueDigestFromDatabase(value: unknown): OverdueDigest {
  if (typeof value !== "object" || value === null) {
    throw malformedDatabaseResult("overdue_digest returned a malformed digest");
  }
  const digest = value as Record<string, unknown>;
  if ((digest.mode !== "daily" && digest.mode !== "once") || !Array.isArray(digest.overdue)) {
    throw malformedDatabaseResult("overdue_digest returned a malformed digest");
  }
  const overdue = digest.overdue.map((value): OverdueLoanView => {
    if (typeof value !== "object" || value === null) {
      throw malformedDatabaseResult("overdue_digest returned a malformed loan row");
    }
    const loan = value as Record<string, unknown>;
    if (
      typeof loan.loan_id !== "string" ||
      typeof loan.listing_name !== "string" ||
      typeof loan.borrower_display_name !== "string" ||
      typeof loan.lender_display_name !== "string" ||
      typeof loan.end_date !== "string"
    ) {
      throw malformedDatabaseResult("overdue_digest returned a malformed loan row");
    }
    return {
      loanId: loan.loan_id,
      listingName: loan.listing_name,
      borrowerDisplayName: loan.borrower_display_name,
      lenderDisplayName: loan.lender_display_name,
      endDate: loan.end_date,
      lastReminderAt:
        loan.last_reminder_at == null
          ? undefined
          : timestampFromDatabase(loan.last_reminder_at, "last_reminder_at"),
    };
  });
  return {
    mode: digest.mode,
    now: timestampFromDatabase(digest.now, "now"),
    overdue,
  };
}

export function createAutomationServiceClient(
  env: AutomationEnv = process.env,
  fetchFn: typeof fetch = fetch,
): AutomationServiceClient {
  const baseUrl = env.SUPABASE_URL;
  if (!baseUrl) {
    throw new AutomationConfigError(
      "SUPABASE_URL is not configured; the automation service client cannot be created",
    );
  }
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new AutomationConfigError(
      "SUPABASE_SERVICE_ROLE_KEY is not configured; the automation service client cannot be created",
    );
  }
  const restBase = `${baseUrl.replace(/\/+$/, "")}/rest/v1`;
  const headers = {
    "content-type": "application/json",
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
  };

  async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    let response: Response;
    try {
      response = await fetchFn(`${restBase}/rpc/${fn}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new AutomationRpcError(
        `automation RPC ${fn} unreachable: ${error instanceof Error ? error.message : String(error)}`,
        0,
      );
    }
    if (!response.ok) {
      let parsed: PostgrestErrorBody | null = null;
      try {
        parsed = (await response.json()) as PostgrestErrorBody;
      } catch {
        parsed = null;
      }
      const message = parsed?.message ?? `HTTP ${response.status}`;
      if (message.includes("Loan not found") || message.includes("loan not found")) {
        throw new UnknownLoanError(message);
      }
      throw new AutomationRpcError(
        `automation RPC ${fn} failed: ${message}`,
        response.status,
        parsed?.code,
      );
    }
    return (await response.json()) as T;
  }

  return {
    async getOverdueDigest() {
      const result = await rpc<unknown>("overdue_digest", {});
      return overdueDigestFromDatabase(result);
    },

    async recordReminderReceipt(args) {
      const result = await rpc<unknown>("record_overdue_reminder_receipt", {
        p_loan_id: args.loanId,
        p_utc_date: args.utcDate,
        p_result: args.result ?? null,
      });
      return receiptFromDatabase(result);
    },

    async notificationReceiptExists(eventId) {
      return await rpc<{ exists: boolean }>("notification_receipt_exists", {
        p_event_id: eventId,
      });
    },

    async recordNotificationReceipt(args) {
      const result = await rpc<unknown>("record_notification_receipt", {
        p_event_id: args.eventId,
        p_loan_id: args.loanId,
        p_result: args.result ?? null,
      });
      return receiptFromDatabase(result);
    },

    async listPendingNotifications(args) {
      const result = await rpc<unknown>("pending_notification_events", {
        p_limit: args.limit,
        p_min_age: `${args.olderThanMs} milliseconds`,
      });
      if (!Array.isArray(result)) {
        throw malformedDatabaseResult(
          "automation RPC pending_notification_events did not return an array",
        );
      }
      const notifications: LoanNotificationPayload[] = [];
      for (const item of result) {
        try {
          notifications.push(notificationFromDatabase(item));
        } catch {
          // A malformed row must be loud, not silently dropped: it indicates a
          // contract drift between the database RPC and this application.
          throw malformedDatabaseResult(
            "automation RPC pending_notification_events returned a malformed notification payload",
          );
        }
      }
      return { notifications };
    },
  };
}
