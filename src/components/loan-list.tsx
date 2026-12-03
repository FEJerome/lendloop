"use client";

import { useState } from "react";
import type { Doc } from "../../convex/_generated/dataModel";
import { findConflictingRequests } from "../../convex/lib/loanDates";

export type LoanView = Pick<
  Doc<"loans">,
  "_id" | "listingId" | "startDate" | "endDate" | "status"
> & {
  listing: {
    _id: Doc<"listings">["_id"];
    name: string;
    category: string;
    condition: "new" | "like_new" | "good" | "well_used";
    description: string;
    status: "available" | "unavailable";
  } | null;
  counterpartyName: string;
};

export type LoanAction =
  | "approve"
  | "reject"
  | "cancel"
  | "requestReturn"
  | "markReturned"
  | "confirmReturned";

type Props = {
  role: "borrower" | "lender";
  loans: LoanView[] | undefined;
  emptyMessage: string;
  submittingId: string | null;
  onAction: (action: LoanAction, loanId: Doc<"loans">["_id"]) => void;
};

const PAGE_SIZE = 5;
const activeStatuses = new Set<Doc<"loans">["status"]>(["requested", "approved", "returnRequested"]);

const statusLabels: Record<Doc<"loans">["status"], string> = {
  requested: "Requested",
  approved: "Approved",
  returnRequested: "Return pending",
  rejected: "Rejected",
  cancelled: "Cancelled",
  returned: "Returned",
};

function statusClass(status: Doc<"loans">["status"]): string {
  return `status-${status === "returnRequested" ? "return-requested" : status}`;
}

type RowProps = {
  loan: LoanView;
  role: "borrower" | "lender";
  submittingId: string | null;
  onAction: Props["onAction"];
  conflictCount: number;
};

function LoanRow({ loan, role, submittingId, onAction, conflictCount }: RowProps) {
  const disabled = submittingId === loan._id;
  const listingUnavailable = loan.listing?.status === "unavailable";
  return (
    <article className="loan-row" data-loan-id={loan._id} data-loan-status={loan.status}>
      <div className="loan-main">
        <div className="loan-title-line">
          <h3>{loan.listing?.name ?? "Listing unavailable"}</h3>
          <span className={`loan-status ${statusClass(loan.status)}`}>{statusLabels[loan.status]}</span>
        </div>
        <p>{role === "borrower" ? `Lender: ${loan.counterpartyName}` : `Borrower: ${loan.counterpartyName}`}</p>
        <p className="loan-dates">{loan.startDate} → {loan.endDate} <span>(UTC)</span></p>
        {role === "borrower" && loan.status === "returnRequested" && (
          <p className="loan-hint">Awaiting lender confirmation</p>
        )}
        {role === "lender" && loan.status === "requested" && !listingUnavailable && conflictCount > 0 && (
          <p className="loan-hint">
            Approving this will auto-reject {conflictCount} conflicting {conflictCount === 1 ? "request" : "requests"}.
          </p>
        )}
        {role === "lender" && loan.status === "requested" && listingUnavailable && (
          <p className="loan-hint">This tool is currently on loan; approval is unavailable.</p>
        )}
      </div>
      <div className="loan-actions" aria-label={`Actions for ${loan.listing?.name ?? "loan"}`}>
        {loan.status === "requested" && role === "lender" && (
          <>
            <button className="primary-action" type="button" disabled={disabled || listingUnavailable} onClick={() => onAction("approve", loan._id)}>Approve</button>
            <button className="secondary-action" type="button" disabled={disabled} onClick={() => onAction("reject", loan._id)}>Reject</button>
          </>
        )}
        {loan.status === "requested" && role === "borrower" && (
          <button className="secondary-action" type="button" disabled={disabled} onClick={() => onAction("cancel", loan._id)}>Cancel request</button>
        )}
        {loan.status === "approved" && role === "borrower" && (
          <>
            <button className="primary-action" type="button" disabled={disabled} onClick={() => onAction("requestReturn", loan._id)}>Request return</button>
            <button className="secondary-action" type="button" disabled={disabled} onClick={() => onAction("cancel", loan._id)}>Cancel loan</button>
          </>
        )}
        {loan.status === "approved" && role === "lender" && (
          <>
            <button className="primary-action" type="button" disabled={disabled} onClick={() => onAction("markReturned", loan._id)}>Mark returned</button>
            <button className="secondary-action" type="button" disabled={disabled} onClick={() => onAction("cancel", loan._id)}>Cancel loan</button>
          </>
        )}
        {loan.status === "returnRequested" && role === "lender" && (
          <>
            <button className="primary-action" type="button" disabled={disabled} onClick={() => onAction("confirmReturned", loan._id)}>Confirm return</button>
            <button className="secondary-action" type="button" disabled={disabled} onClick={() => onAction("cancel", loan._id)}>Cancel loan</button>
          </>
        )}
        {loan.status === "returnRequested" && role === "borrower" && (
          <button className="secondary-action" type="button" disabled={disabled} onClick={() => onAction("cancel", loan._id)}>Cancel loan</button>
        )}
        {disabled && <span className="loading-note">Updating…</span>}
      </div>
    </article>
  );
}

export function LoanList({ role, loans, emptyMessage, submittingId, onAction }: Props) {
  const [activeLimit, setActiveLimit] = useState(PAGE_SIZE);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(PAGE_SIZE);

  if (loans === undefined) return <p className="loading-note">Loading requests…</p>;
  if (loans.length === 0) {
    return (
      <div className="empty-state loan-empty">
        <h3>Nothing here yet.</h3>
        <p>{emptyMessage}</p>
      </div>
    );
  }

  // Server queries use the creation-time index order (newest first); filtering preserves it.
  const active = loans.filter((loan) => activeStatuses.has(loan.status));
  const history = loans.filter((loan) => !activeStatuses.has(loan.status));
  const shownActive = active.slice(0, activeLimit);
  const shownHistory = history.slice(0, historyLimit);
  const conflictsFor = (loan: LoanView) => role === "lender" && loan.status === "requested"
    ? findConflictingRequests(loans, loan).length
    : 0;

  return (
    <div className="loan-list">
      <section className="loan-group loan-group-active" aria-label="Active requests">
        <h3 className="loan-group-title">Active</h3>
        {active.length === 0 ? (
          <div className="loan-group-empty">
            <p>Nothing active right now.</p>
            <p>{emptyMessage}</p>
          </div>
        ) : (
          <>
            <p className="loan-group-count">Showing {shownActive.length} of {active.length}</p>
            <div className="loan-group-rows">
              {shownActive.map((loan) => (
                <LoanRow key={loan._id} loan={loan} role={role} submittingId={submittingId} onAction={onAction} conflictCount={conflictsFor(loan)} />
              ))}
            </div>
            {shownActive.length < active.length && (
              <button
                className="secondary-action load-more"
                type="button"
                onClick={() => setActiveLimit((limit) => limit + PAGE_SIZE)}
              >
                Load more
              </button>
            )}
          </>
        )}
      </section>

      {history.length > 0 && (
        <section className="loan-group loan-group-history" aria-label="Past requests">
          <button
            className="history-toggle"
            type="button"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
          >
            History ({history.length}) <span aria-hidden="true">{historyOpen ? "−" : "+"}</span>
          </button>
          {historyOpen && (
            <div className="history-panel">
              <p className="loan-group-count">Showing {shownHistory.length} of {history.length}</p>
              <div className="loan-group-rows">
                {shownHistory.map((loan) => (
                  <LoanRow key={loan._id} loan={loan} role={role} submittingId={submittingId} onAction={onAction} conflictCount={0} />
                ))}
              </div>
              {shownHistory.length < history.length && (
                <button
                  className="secondary-action load-more"
                  type="button"
                  onClick={() => setHistoryLimit((limit) => limit + PAGE_SIZE)}
                >
                  Load more
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
