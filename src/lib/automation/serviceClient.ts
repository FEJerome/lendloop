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
import { isLoanNotificationPayload } from "./notificationPayload";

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
      return await rpc<OverdueDigest>("get_overdue_digest", {});
    },

    async recordReminderReceipt(args) {
      return await rpc<ReceiptWriteResult>("record_reminder_receipt", {
        loan_id: args.loanId,
        utc_date: args.utcDate,
        result: args.result ?? null,
      });
    },

    async notificationReceiptExists(eventId) {
      return await rpc<{ exists: boolean }>("notification_receipt_exists", {
        event_id: eventId,
      });
    },

    async recordNotificationReceipt(args) {
      return await rpc<ReceiptWriteResult>("record_notification_receipt", {
        event_id: args.eventId,
        loan_id: args.loanId,
        result: args.result ?? null,
      });
    },

    async listPendingNotifications(args) {
      const result = await rpc<{ notifications?: unknown }>("list_pending_notifications", {
        older_than_ms: args.olderThanMs,
        max_rows: args.limit,
      });
      const raw = Array.isArray(result?.notifications) ? result.notifications : [];
      const notifications: LoanNotificationPayload[] = [];
      for (const item of raw) {
        if (!isLoanNotificationPayload(item)) {
          // A malformed row must be loud, not silently dropped: it indicates a
          // contract drift between the database RPC and this application.
          throw new AutomationRpcError(
            "automation RPC list_pending_notifications returned a malformed notification payload",
            200,
          );
        }
        notifications.push(item);
      }
      return { notifications };
    },
  };
}
