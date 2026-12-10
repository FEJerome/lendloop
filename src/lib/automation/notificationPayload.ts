/**
 * Canonical notification wire format for the Next.js -> n8n dispatch path.
 *
 * The database loan RPCs commit the business transaction and return the
 * notification payload fields; this module serializes them into the exact
 * byte shape that both sides sign. The n8n verify node in
 * automation/workflows/request-notifications.json reconstructs the same
 * string from parsed JSON fields, so the key order here is contractual:
 * if fields ever change, bump both sides together.
 *
 * The browser never submits this payload; it is assembled server-side from
 * the committed RPC result. See docs/features/supabase-notification-contract.md
 * sections 1-2.
 */

export const LOAN_NOTIFICATION_TYPES = [
  "requested",
  "approved",
  "rejected",
  "cancelled",
  "returnRequested",
  "returned",
] as const;
export type LoanNotificationType = (typeof LOAN_NOTIFICATION_TYPES)[number];

/** Webhook path on the n8n side; must match the exported workflow. */
export const N8N_NOTIFY_WEBHOOK_PATH = "/webhook/lendloop-notify";

export type LoanNotificationPayload = {
  eventId: string;
  loanId: string;
  type: LoanNotificationType;
  listingName: string;
  recipientDisplayName: string;
  message: string;
};

/**
 * Deterministic wire form: fixed key order and explicit field reads, so the
 * signed bytes do not depend on the key order of the RPC result object.
 */
export function canonicalNotificationBody(payload: LoanNotificationPayload): string {
  return JSON.stringify({
    eventId: payload.eventId,
    loanId: payload.loanId,
    type: payload.type,
    listingName: payload.listingName,
    recipientDisplayName: payload.recipientDisplayName,
    message: payload.message,
  });
}

/** Structural guard for payloads coming back from the pending-notification RPC. */
export function isLoanNotificationPayload(value: unknown): value is LoanNotificationPayload {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.eventId === "string" &&
    typeof candidate.loanId === "string" &&
    typeof candidate.type === "string" &&
    (LOAN_NOTIFICATION_TYPES as readonly string[]).includes(candidate.type) &&
    typeof candidate.listingName === "string" &&
    typeof candidate.recipientDisplayName === "string" &&
    typeof candidate.message === "string"
  );
}
