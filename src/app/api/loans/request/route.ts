import { NextResponse } from "next/server";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import { LoanMutationError, requestLoanOnServer } from "@/lib/server/loanMutations";

function json(status: number, body: Record<string, unknown>): NextResponse {
  return NextResponse.json(body, { status });
}

/**
 * POST /api/loans/request — body: { listingId, startDate, endDate }.
 * Runs the user-scoped request_loan RPC, then dispatches the committed
 * notification. The browser never sends notification payloads.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "malformed-body" });
  }
  const { listingId, startDate, endDate } = (body ?? {}) as Record<string, unknown>;
  if (typeof listingId !== "string" || typeof startDate !== "string" || typeof endDate !== "string") {
    return json(400, { error: "listingId, startDate and endDate are required strings" });
  }

  try {
    const client = await createRouteHandlerClient();
    const { result, dispatch } = await requestLoanOnServer(client, { listingId, startDate, endDate });
    return json(200, {
      loanId: result.loanId,
      notificationDelivered: dispatch.every((entry) => entry.ok),
    });
  } catch (error) {
    if (error instanceof LoanMutationError) {
      return json(error.status, { error: error.message });
    }
    console.error("loan request failed:", error instanceof Error ? error.message : error);
    return json(500, { error: "loan-request-failed" });
  }
}
