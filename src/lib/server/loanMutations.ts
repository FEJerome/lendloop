/**
 * Server-side loan mutation pipeline (the "Next.js mutation entry point" in
 * docs/features/supabase-notification-contract.md section 1).
 *
 * Flow: user-scoped RPC with the request's real session -> map the committed
 * snake_case result -> dispatch every returned notification to n8n. Dispatch
 * failure never fails the business response; the committed event stays
 * recoverable through the pending-notifications sweep.
 *
 * The browser NEVER submits a notification payload; payloads only come from
 * the committed RPC result.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  tryDispatchLoanNotification,
  type TryDispatchResult,
} from "@/lib/automation/dispatch";
import {
  mapLoanMutationResult,
  type LoanMutationResult,
} from "@/lib/loanViews";

export const LOAN_ACTIONS = [
  "approve",
  "reject",
  "cancel",
  "requestReturn",
  "markReturned",
  "confirmReturned",
] as const;

export type LoanAction = (typeof LOAN_ACTIONS)[number];

export function isLoanAction(value: unknown): value is LoanAction {
  return typeof value === "string" && (LOAN_ACTIONS as readonly string[]).includes(value);
}

const ACTION_TO_RPC: Record<LoanAction, string> = {
  approve: "approve_loan",
  reject: "reject_loan",
  cancel: "cancel_loan",
  requestReturn: "request_return",
  markReturned: "mark_returned",
  confirmReturned: "confirm_returned",
};

/** Raised for caller-facing business rejections; carries the database message verbatim. */
export class LoanMutationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "LoanMutationError";
    this.status = status;
  }
}

type Client = Pick<SupabaseClient, "rpc">;

export type LoanMutationOutcome = {
  result: LoanMutationResult;
  dispatch: TryDispatchResult[];
};

type Deps = {
  dispatch?: (payload: LoanMutationResult["notifications"][number]) => Promise<TryDispatchResult>;
};

async function runMutation(
  client: Client,
  rpcName: string,
  args: Record<string, unknown>,
  deps: Deps,
): Promise<LoanMutationOutcome> {
  const { data, error } = await client.rpc(rpcName, args);
  if (error) {
    const message = error.message || "The loan update was rejected";
    // The database uses SQLSTATE 42501 for authentication/authorization
    // rejections ("Not authenticated", "Only the listing owner can…").
    const status = error.code === "42501" ? 401 : 400;
    throw new LoanMutationError(message, status);
  }
  const result = mapLoanMutationResult(data);
  const dispatchFn = deps.dispatch ?? tryDispatchLoanNotification;
  const dispatch: TryDispatchResult[] = [];
  for (const notification of result.notifications) {
    // Sequential: at most a handful of notifications per mutation (approval
    // auto-rejections), and ordering keeps the mock log readable.
    dispatch.push(await dispatchFn(notification));
  }
  return { result, dispatch };
}

export async function requestLoanOnServer(
  client: Client,
  input: { listingId: string; startDate: string; endDate: string },
  deps: Deps = {},
): Promise<LoanMutationOutcome> {
  return await runMutation(client, "request_loan", {
    p_listing_id: input.listingId,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
  }, deps);
}

export async function transitionLoanOnServer(
  client: Client,
  loanId: string,
  action: LoanAction,
  deps: Deps = {},
): Promise<LoanMutationOutcome> {
  return await runMutation(client, ACTION_TO_RPC[action], { p_loan_id: loanId }, deps);
}
