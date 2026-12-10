/**
 * Browser-side calls into the loan mutation server entry points. Errors are
 * rethrown as Error(serverMessage) so humanError surfaces the database's
 * exact rejection wording, preserving the original feedback semantics.
 */

import type { LoanAction } from "@/lib/server/loanMutations";

async function postJson(url: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new Error(
      typeof payload.error === "string" && payload.error.length > 0
        ? payload.error
        : `The loan update failed with status ${response.status}`,
    );
  }
  return payload;
}

export async function requestLoan(input: {
  listingId: string;
  startDate: string;
  endDate: string;
}): Promise<{ loanId: string }> {
  const payload = await postJson("/api/loans/request", { ...input });
  return { loanId: String(payload.loanId) };
}

export type TransitionResult = {
  loanId: string;
  autoRejectedCount?: number;
  availabilityRestored?: boolean | null;
};

export async function transitionLoan(loanId: string, action: LoanAction): Promise<TransitionResult> {
  const payload = await postJson(`/api/loans/${encodeURIComponent(loanId)}/transition`, { action });
  const result: TransitionResult = { loanId: String(payload.loanId) };
  if (typeof payload.autoRejectedCount === "number") result.autoRejectedCount = payload.autoRejectedCount;
  if ("availabilityRestored" in payload) {
    result.availabilityRestored = payload.availabilityRestored as boolean | null;
  }
  return result;
}
