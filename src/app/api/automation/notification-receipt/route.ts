/**
 * GET /api/automation/notification-receipt?eventId=...
 *   Signed existence precheck for receipt key `notify:{eventId}`; n8n uses it
 *   to suppress duplicate mock-log writes on webhook replay. No writes.
 *
 * POST /api/automation/notification-receipt
 *   Signed write-back of one request-notification receipt. Body:
 *   { eventId: string, loanId: uuid, result?: string }. Idempotent on the
 *   `notify:{eventId}` key; unknown loans are a deterministic 400.
 */

import { automationErrorResponse, createVerifiedServiceClient } from "@/lib/automation/routeSupport";
import { isUuid } from "@/lib/automation/serviceClient";
import {
  jsonResponse,
  parseJsonBody,
  readAndVerifyAutomationRequest,
} from "@/lib/automation/verifyRequest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const { rejection } = await readAndVerifyAutomationRequest(request);
  if (rejection) return rejection;

  const eventId = new URL(request.url).searchParams.get("eventId");
  if (!eventId) {
    console.warn("automation notification receipt lookup rejected: missing eventId");
    return jsonResponse(400, { error: "missing-event-id" });
  }

  const { client, response } = createVerifiedServiceClient();
  if (response) return response;

  try {
    const result = await client.notificationReceiptExists(eventId);
    return jsonResponse(200, result);
  } catch (error) {
    return automationErrorResponse(error, "notification receipt lookup");
  }
}

export async function POST(request: Request): Promise<Response> {
  const { rawBody, rejection } = await readAndVerifyAutomationRequest(request);
  if (rejection) return rejection;

  const body = parseJsonBody(rawBody);
  if (
    body === null ||
    typeof body.eventId !== "string" ||
    typeof body.loanId !== "string" ||
    !isUuid(body.loanId)
  ) {
    console.warn("automation notification receipt rejected: malformed body");
    return jsonResponse(400, { error: "malformed-body" });
  }

  const { client, response } = createVerifiedServiceClient();
  if (response) return response;

  try {
    const result = await client.recordNotificationReceipt({
      eventId: body.eventId,
      loanId: body.loanId,
      result: typeof body.result === "string" ? body.result : undefined,
    });
    return jsonResponse(200, { ok: true, ...result });
  } catch (error) {
    return automationErrorResponse(error, "notification receipt");
  }
}
