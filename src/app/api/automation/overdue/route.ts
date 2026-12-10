/**
 * GET /api/automation/overdue
 *
 * Signed read for the n8n overdue-reminder workflow: the current global
 * policy mode plus every still-borrowed loan (approved or returnRequested)
 * whose endDate is before today (UTC). HMAC verification runs before the
 * service-role client is created. See docs/automation-supabase.md.
 */

import { automationErrorResponse, createVerifiedServiceClient } from "@/lib/automation/routeSupport";
import { jsonResponse, readAndVerifyAutomationRequest } from "@/lib/automation/verifyRequest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const { rejection } = await readAndVerifyAutomationRequest(request);
  if (rejection) return rejection;

  const { client, response } = createVerifiedServiceClient();
  if (response) return response;

  try {
    const digest = await client.getOverdueDigest();
    return jsonResponse(200, digest);
  } catch (error) {
    return automationErrorResponse(error, "overdue digest");
  }
}
