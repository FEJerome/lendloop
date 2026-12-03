import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalAction, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  signAutomationPayload,
} from "./lib/automationHmac";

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
 * Deterministic wire form: fixed key order so the n8n side can reconstruct
 * the exact signed bytes from the parsed JSON fields. If fields ever change,
 * bump both sides together (n8n verify node in automation/workflows/).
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

export function loanNotificationMessage(
  type: LoanNotificationType,
  listingName: string,
  actorDisplayName: string,
): string {
  switch (type) {
    case "requested":
      return `${actorDisplayName} requested to borrow "${listingName}".`;
    case "approved":
      return `Your request to borrow "${listingName}" was approved.`;
    case "rejected":
      return `Your request to borrow "${listingName}" was rejected.`;
    case "cancelled":
      return `The loan for "${listingName}" was cancelled by ${actorDisplayName}.`;
    case "returnRequested":
      return `${actorDisplayName} requested to return "${listingName}".`;
    case "returned":
      return `The loan of "${listingName}" was marked as returned.`;
  }
}

/**
 * Schedule notification delivery after a loan mutation. The mutation only
 * schedules; it never awaits external HTTP inside the transaction.
 * `eventId` is the loanEvents row id, deterministic per business event, so
 * n8n retries and webhook replays dedupe on the Convex receipt key
 * `notify:{eventId}`.
 */
export function scheduleLoanNotification(
  ctx: MutationCtx,
  args: {
    eventId: string;
    loanId: Id<"loans">;
    type: LoanNotificationType;
    listingName: string;
    recipientDisplayName: string;
    message: string;
  },
): void {
  ctx.scheduler.runAfter(0, internal.notifications.sendLoanNotification, args);
}

/**
 * Deliver one loan notification to the n8n webhook with the shared HMAC
 * signature. Failures are loud: a missing configuration or a non-2xx
 * response throws, which surfaces in Convex logs and leaves the
 * `notify:{eventId}` receipt absent (detectable).
 */
export const sendLoanNotification = internalAction({
  args: {
    eventId: v.string(),
    loanId: v.id("loans"),
    type: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("cancelled"),
      v.literal("returnRequested"),
      v.literal("returned"),
    ),
    listingName: v.string(),
    recipientDisplayName: v.string(),
    message: v.string(),
  },
  handler: async (_ctx, args) => {
    const baseUrl = process.env.N8N_WEBHOOK_BASE_URL;
    if (!baseUrl) {
      throw new Error(
        `N8N_WEBHOOK_BASE_URL is not configured; notification ${args.eventId} cannot be delivered`,
      );
    }
    const secret = process.env.LENDLOOP_AUTOMATION_HMAC_SECRET;
    if (!secret) {
      throw new Error(
        `LENDLOOP_AUTOMATION_HMAC_SECRET is not configured; notification ${args.eventId} cannot be signed`,
      );
    }
    const body = canonicalNotificationBody({ ...args, loanId: args.loanId as string });
    const timestampSeconds = Math.floor(Date.now() / 1000);
    const signature = await signAutomationPayload(secret, timestampSeconds, body);
    const url = `${baseUrl.replace(/\/+$/, "")}${N8N_NOTIFY_WEBHOOK_PATH}`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [AUTOMATION_TIMESTAMP_HEADER]: String(timestampSeconds),
        [AUTOMATION_SIGNATURE_HEADER]: signature,
      },
      body,
      // Bounded delivery time; a hung endpoint must not pin the action.
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(
        `n8n notification webhook failed with status ${response.status} for event ${args.eventId}`,
      );
    }
    return { eventId: args.eventId, deliveredTo: url, status: response.status };
  },
});
