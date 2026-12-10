import { NextResponse } from "next/server";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import {
  isLoanAction,
  LoanMutationError,
  transitionLoanOnServer,
} from "@/lib/server/loanMutations";

function json(status: number, body: Record<string, unknown>): NextResponse {
  return NextResponse.json(body, { status });
}

type RouteContext = { params: Promise<{ loanId: string }> };

/**
 * POST /api/loans/[loanId]/transition — body: { action }.
 * One consistent server entry for approve/reject/cancel/requestReturn/
 * markReturned/confirmReturned; each runs its user-scoped RPC with the
 * request's real session, then dispatches the committed notification(s).
 */
export async function POST(request: Request, context: RouteContext) {
  const { loanId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "malformed-body" });
  }
  const action = (body as Record<string, unknown> | null)?.action;
  if (!isLoanAction(action)) {
    return json(400, { error: "unknown loan action" });
  }

  try {
    const client = await createRouteHandlerClient();
    const { result, dispatch } = await transitionLoanOnServer(client, loanId, action);
    const response: Record<string, unknown> = {
      loanId: result.loanId,
      notificationDelivered: dispatch.every((entry) => entry.ok),
    };
    if (result.autoRejectedCount !== undefined) response.autoRejectedCount = result.autoRejectedCount;
    if (result.availabilityRestored !== undefined) response.availabilityRestored = result.availabilityRestored;
    return json(200, response);
  } catch (error) {
    if (error instanceof LoanMutationError) {
      return json(error.status, { error: error.message });
    }
    console.error(`loan ${action} failed:`, error instanceof Error ? error.message : error);
    return json(500, { error: "loan-transition-failed" });
  }
}
