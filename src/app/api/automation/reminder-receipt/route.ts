/**
 * POST /api/automation/reminder-receipt
 *
 * Signed write-back of one overdue-reminder receipt. Body:
 * { loanId: uuid, utcDate: "YYYY-MM-DD", result?: string }.
 * The database function inserts receipt key `overdue:{loanId}:{utcDate}`
 * idempotently and stamps loans.last_reminder_at; replays are no-ops.
 * Unknown loans map to a deterministic 400 so n8n does not retry them.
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

const UTC_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request: Request): Promise<Response> {
  const { rawBody, rejection } = await readAndVerifyAutomationRequest(request);
  if (rejection) return rejection;

  const body = parseJsonBody(rawBody);
  if (
    body === null ||
    typeof body.loanId !== "string" ||
    !isUuid(body.loanId) ||
    typeof body.utcDate !== "string" ||
    !UTC_DATE_PATTERN.test(body.utcDate)
  ) {
    console.warn("automation reminder receipt rejected: malformed body");
    return jsonResponse(400, { error: "malformed-body" });
  }

  const { client, response } = createVerifiedServiceClient();
  if (response) return response;

  try {
    const result = await client.recordReminderReceipt({
      loanId: body.loanId,
      utcDate: body.utcDate,
      result: typeof body.result === "string" ? body.result : undefined,
    });
    return jsonResponse(200, { ok: true, ...result });
  } catch (error) {
    return automationErrorResponse(error, "reminder receipt");
  }
}
