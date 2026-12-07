/**
 * Lending state machine — a browser-only subset of the production loans
 * contract (docs/features/loans-contract-draft.md).
 *
 * Subset scope:
 *   requested  -> approved | rejected | cancelled
 *   approved   -> returnRequested | returned | cancelled
 *   returnRequested -> returned | cancelled
 * Terminal states (rejected / cancelled / returned) accept no transitions.
 *
 * Simplifications versus production (deliberate, demo-only):
 *   - A single borrower persona and a single owner persona; the visitor
 *     drives both via the role switch.
 *   - No real calendar validation: date ranges come from presets.
 *   - No soft-deleted listings, no multi-borrower conflict auto-rejection.
 * Illegal transitions are rejected by throwing TransitionError; the UI never
 * renders buttons for them, so this is defense in depth.
 */

export type Role = "borrower" | "owner";

export type LoanStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "cancelled"
  | "returnRequested"
  | "returned";

export type ToolId = "drill" | "ladder" | "mower";

export interface DateRange {
  startDate: string; // YYYY-MM-DD, UTC date-only
  endDate: string;
}

export interface LoanEvent {
  fromStatus: LoanStatus | null; // null on creation, mirroring production
  toStatus: LoanStatus;
  actor: Role;
}

export interface Loan {
  id: string;
  toolId: ToolId;
  status: LoanStatus;
  startDate: string;
  endDate: string;
  events: LoanEvent[];
}

export interface DemoState {
  loans: Loan[];
  nextLoanNumber: number;
}

export const TERMINAL_STATUSES: readonly LoanStatus[] = ["rejected", "cancelled", "returned"];

/** Statuses that count as an "active" loan for one borrower per tool. */
export const ACTIVE_STATUSES: readonly LoanStatus[] = ["requested", "approved", "returnRequested"];

export class TransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransitionError";
  }
}

export function initialState(): DemoState {
  return { loans: [], nextLoanNumber: 1 };
}

/** A tool leaves the shelf only while a loan holds it (approved or return pending). */
export function isToolAvailable(state: DemoState, toolId: ToolId): boolean {
  return !state.loans.some(
    (loan) => loan.toolId === toolId && (loan.status === "approved" || loan.status === "returnRequested"),
  );
}

function findLoan(state: DemoState, loanId: string): Loan {
  const loan = state.loans.find((entry) => entry.id === loanId);
  if (!loan) throw new TransitionError(`Unknown loan: ${loanId}`);
  return loan;
}

function withTransition(state: DemoState, loanId: string, toStatus: LoanStatus, actor: Role): DemoState {
  return {
    ...state,
    loans: state.loans.map((loan) =>
      loan.id === loanId
        ? {
            ...loan,
            status: toStatus,
            events: [...loan.events, { fromStatus: loan.status, toStatus, actor }],
          }
        : loan,
    ),
  };
}

function requireStatus(loan: Loan, expected: LoanStatus, action: string): void {
  if (loan.status !== expected) {
    throw new TransitionError(
      `Cannot ${action} a loan in status "${loan.status}" (requires "${expected}").`,
    );
  }
}

function requireActor(actor: Role, expected: Role | Role[], action: string): void {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(actor)) {
    throw new TransitionError(`The ${actor} cannot ${action}; allowed: ${allowed.join(", ")}.`);
  }
}

/** Borrower requests a tool for a preset range. */
export function requestLoan(state: DemoState, toolId: ToolId, range: DateRange): DemoState {
  if (!isToolAvailable(state, toolId)) {
    throw new TransitionError("This tool is not available right now.");
  }
  const duplicate = state.loans.some(
    (loan) => loan.toolId === toolId && ACTIVE_STATUSES.includes(loan.status),
  );
  if (duplicate) {
    throw new TransitionError("An active loan already exists for this tool.");
  }
  const loan: Loan = {
    id: `loan-${state.nextLoanNumber}`,
    toolId,
    status: "requested",
    startDate: range.startDate,
    endDate: range.endDate,
    events: [{ fromStatus: null, toStatus: "requested", actor: "borrower" }],
  };
  return { loans: [...state.loans, loan], nextLoanNumber: state.nextLoanNumber + 1 };
}

/** Owner approves a pending request; the tool leaves the shelf. */
export function approve(state: DemoState, loanId: string, actor: Role): DemoState {
  requireActor(actor, "owner", "approve");
  const loan = findLoan(state, loanId);
  requireStatus(loan, "requested", "approve");
  if (!isToolAvailable(state, loan.toolId)) {
    throw new TransitionError("This tool is already allocated to another loan.");
  }
  return withTransition(state, loanId, "approved", actor);
}

/** Owner rejects a pending request; availability is unchanged. */
export function reject(state: DemoState, loanId: string, actor: Role): DemoState {
  requireActor(actor, "owner", "reject");
  const loan = findLoan(state, loanId);
  requireStatus(loan, "requested", "reject");
  return withTransition(state, loanId, "rejected", actor);
}

/**
 * Cancel: borrower-only while requested (the owner must reject instead);
 * either participant once approved or return-requested.
 */
export function cancel(state: DemoState, loanId: string, actor: Role): DemoState {
  const loan = findLoan(state, loanId);
  if (loan.status === "requested") {
    requireActor(actor, "borrower", "cancel a pending request");
  } else if (loan.status === "approved" || loan.status === "returnRequested") {
    requireActor(actor, ["borrower", "owner"], "cancel");
  } else {
    throw new TransitionError(`Cannot cancel a loan in status "${loan.status}".`);
  }
  return withTransition(state, loanId, "cancelled", actor);
}

/** Borrower asks to return an approved loan (two-step return, step 1). */
export function requestReturn(state: DemoState, loanId: string, actor: Role): DemoState {
  requireActor(actor, "borrower", "request a return");
  const loan = findLoan(state, loanId);
  requireStatus(loan, "approved", "request a return");
  return withTransition(state, loanId, "returnRequested", actor);
}

/** Owner marks an approved loan returned directly (offline hand-back). */
export function markReturned(state: DemoState, loanId: string, actor: Role): DemoState {
  requireActor(actor, "owner", "mark returned");
  const loan = findLoan(state, loanId);
  requireStatus(loan, "approved", "mark returned");
  return withTransition(state, loanId, "returned", actor);
}

/** Owner confirms receipt of a return-requested loan (two-step return, step 2). */
export function confirmReturned(state: DemoState, loanId: string, actor: Role): DemoState {
  requireActor(actor, "owner", "confirm a return");
  const loan = findLoan(state, loanId);
  requireStatus(loan, "returnRequested", "confirm a return");
  return withTransition(state, loanId, "returned", actor);
}
