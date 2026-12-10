/**
 * GET /api/automation/pending-notifications?limit=...
 *
 * Signed read for the n8n recovery sweep: committed loan-notification events
 * that have no `notify:{eventId}` receipt yet, oldest first. The database
 * function excludes events younger than PENDING_MIN_AGE_MS (ten minutes) so
 * the sweep does not race the immediate dispatch path; the window is fixed
 * server-side, not caller-controlled. `limit` is bounded to [1, 200] and
 * defaults to 50.
 */

import { automationErrorResponse, createVerifiedServiceClient } from "@/lib/automation/routeSupport";
import { jsonResponse, readAndVerifyAutomationRequest } from "@/lib/automation/verifyRequest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PENDING_MIN_AGE_MS = 10 * 60 * 1000;
export const PENDING_DEFAULT_LIMIT = 50;
export const PENDING_MAX_LIMIT = 200;

function parseLimit(raw: string | null): number | null {
  if (raw === null) return PENDING_DEFAULT_LIMIT;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  if (value < 1 || value > PENDING_MAX_LIMIT) return null;
  return value;
}

export async function GET(request: Request): Promise<Response> {
  const { rejection } = await readAndVerifyAutomationRequest(request);
  if (rejection) return rejection;

  const limit = parseLimit(new URL(request.url).searchParams.get("limit"));
  if (limit === null) {
    console.warn("automation pending notifications rejected: invalid limit");
    return jsonResponse(400, { error: "invalid-limit" });
  }

  const { client, response } = createVerifiedServiceClient();
  if (response) return response;

  try {
    const result = await client.listPendingNotifications({
      olderThanMs: PENDING_MIN_AGE_MS,
      limit,
    });
    return jsonResponse(200, result);
  } catch (error) {
    return automationErrorResponse(error, "pending notifications");
  }
}
