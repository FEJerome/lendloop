import { httpRouter } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  verifyAutomationSignature,
} from "./lib/automationHmac";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Verify the HMAC signature on one inbound automation request. Callers read
 * the raw body once (Request bodies are single-use streams) and pass it in;
 * GET requests pass the empty string. Returns null when the request is
 * authentic, otherwise the rejection Response. Every rejection is logged so
 * failures stay visible in Convex logs.
 */
async function rejectUnlessAuthentic(request: Request, rawBody: string): Promise<Response | null> {
  const secret = process.env.LENDLOOP_AUTOMATION_HMAC_SECRET;
  if (!secret) {
    console.error("automation request rejected: LENDLOOP_AUTOMATION_HMAC_SECRET is not configured");
    return jsonResponse(500, { error: "automation-secret-missing" });
  }
  const verification = await verifyAutomationSignature({
    secret,
    timestamp: request.headers.get(AUTOMATION_TIMESTAMP_HEADER),
    signature: request.headers.get(AUTOMATION_SIGNATURE_HEADER),
    rawBody,
  });
  if (!verification.ok) {
    console.warn(`automation request rejected: ${verification.reason}`);
    return jsonResponse(401, { error: verification.reason });
  }
  return null;
}

function parseJsonBody(rawBody: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Signed read for the n8n overdue workflow: current policy mode plus every
 * still-borrowed loan whose endDate is before today (UTC).
 */
export const getOverdue = httpAction(async (ctx, request) => {
  const rawBody = await request.text();
  const rejection = await rejectUnlessAuthentic(request, rawBody);
  if (rejection) return rejection;
  const digest = await ctx.runQuery(internal.automation.overdueDigest, {});
  return jsonResponse(200, digest);
});

/** Map a deterministic "unknown target" mutation error to 400 so n8n does not retry it. */
async function runReceiptMutation(
  run: () => Promise<unknown>,
): Promise<Response> {
  try {
    const result = await run();
    return jsonResponse(200, { ok: true, ...(result as object) });
  } catch (error) {
    if (error instanceof Error && error.message.includes("Loan not found")) {
      console.warn("automation receipt rejected: unknown loan");
      return jsonResponse(400, { error: "unknown-loan" });
    }
    throw error;
  }
}

/**
 * Signed write-back of one overdue-reminder receipt. The Convex mutation
 * inserts receipt key `overdue:{loanId}:{utcDate}` idempotently and patches
 * loans.lastReminderAt.
 */
export const postReminderReceipt = httpAction(async (ctx, request) => {
  const rawBody = await request.text();
  const rejection = await rejectUnlessAuthentic(request, rawBody);
  if (rejection) return rejection;
  const body = parseJsonBody(rawBody);
  if (body === null || typeof body.loanId !== "string" || typeof body.utcDate !== "string") {
    console.warn("automation reminder receipt rejected: malformed body");
    return jsonResponse(400, { error: "malformed-body" });
  }
  const loanId = body.loanId as Id<"loans">;
  const utcDate: string = body.utcDate;
  const result = typeof body.result === "string" ? body.result : undefined;
  return await runReceiptMutation(async () => await ctx.runMutation(internal.automation.recordReminderReceipt, {
    loanId,
    utcDate,
    result,
  }));
});

/** Signed lookup used by n8n to suppress duplicate mock-log writes on replay. */
export const getNotificationReceipt = httpAction(async (ctx, request) => {
  const rawBody = await request.text();
  const rejection = await rejectUnlessAuthentic(request, rawBody);
  if (rejection) return rejection;
  const eventId = new URL(request.url).searchParams.get("eventId");
  if (!eventId) {
    console.warn("automation notification receipt lookup rejected: missing eventId");
    return jsonResponse(400, { error: "missing-event-id" });
  }
  const result = await ctx.runQuery(internal.automation.notificationReceiptExists, { eventId });
  return jsonResponse(200, result);
});

/**
 * Signed write-back of one request-notification receipt. Key
 * `notify:{eventId}`; idempotent so webhook replays stay no-ops.
 */
export const postNotificationReceipt = httpAction(async (ctx, request) => {
  const rawBody = await request.text();
  const rejection = await rejectUnlessAuthentic(request, rawBody);
  if (rejection) return rejection;
  const body = parseJsonBody(rawBody);
  if (body === null || typeof body.eventId !== "string" || typeof body.loanId !== "string") {
    console.warn("automation notification receipt rejected: malformed body");
    return jsonResponse(400, { error: "malformed-body" });
  }
  const eventId: string = body.eventId;
  const loanId = body.loanId as Id<"loans">;
  const result = typeof body.result === "string" ? body.result : undefined;
  return await runReceiptMutation(async () => await ctx.runMutation(internal.automation.recordNotificationReceipt, {
    eventId,
    loanId,
    result,
  }));
});

const http = httpRouter();

http.route({ path: "/automation/overdue", method: "GET", handler: getOverdue });
http.route({ path: "/automation/reminder-receipt", method: "POST", handler: postReminderReceipt });
http.route({ path: "/automation/notification-receipt", method: "GET", handler: getNotificationReceipt });
http.route({ path: "/automation/notification-receipt", method: "POST", handler: postNotificationReceipt });

export default http;
