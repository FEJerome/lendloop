"use client";

import { useState } from "react";
import { humanError } from "@/lib/errors";
import { loanCompletionMessage, RETURN_REQUESTED_MESSAGE } from "@/lib/loan-feedback";
import { transitionLoan, type TransitionResult } from "@/lib/loanActions";
import type { LoanAction } from "@/lib/server/loanMutations";
import { ListingManager } from "@/components/listing-manager";
import { LoanList } from "@/components/loan-list";
import { useSession } from "@/components/supabase-provider";
import { listIncomingRequests, listMyBorrowing } from "@/lib/queries";
import { useRemoteData } from "@/lib/useRemoteData";

const tabs = [
  { id: "listings", label: "My listings" },
  { id: "borrowing", label: "My requests" },
  { id: "incoming", label: "Incoming requests" },
] as const;

export type WorkshopTab = (typeof tabs)[number]["id"];

type Props = {
  activeTab: WorkshopTab;
  onTabChange: (tab: WorkshopTab) => void;
};

export function LoanWorkspace(props: Props) {
  const { status } = useSession();
  if (status !== "signed-in") return null;
  return <LoanWorkspaceInner {...props} />;
}

function actionSuccessMessage(action: LoanAction, result: TransitionResult): string {
  if (action === "approve") {
    const count = result.autoRejectedCount ?? 0;
    const autoNote = count > 0
      ? ` ${count} conflicting ${count === 1 ? "request was" : "requests were"} automatically rejected.`
      : "";
    return `Loan approved.${autoNote} This tool is unavailable until it is returned or cancelled.`;
  }
  if (action === "reject") {
    return "Request rejected. The listing remains available to other neighbors.";
  }
  if (action === "cancel") {
    return loanCompletionMessage("cancel", result.availabilityRestored ?? null);
  }
  if (action === "requestReturn") {
    return RETURN_REQUESTED_MESSAGE;
  }
  return loanCompletionMessage("return", result.availabilityRestored ?? null);
}

function LoanWorkspaceInner({ activeTab, onTabChange }: Props) {
  const { supabase, profile, status } = useSession();
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The database auth trigger creates the profile synchronously at sign-up;
  // `profileReady` only covers the brief read window (and retries via polling).
  const profileReady = status === "signed-in" && profile != null;
  const borrowing = useRemoteData(
    () => (profileReady ? listMyBorrowing(supabase) : Promise.resolve([])),
    [supabase, profileReady],
  );
  const incoming = useRemoteData(
    () => (profileReady ? listIncomingRequests(supabase) : Promise.resolve([])),
    [supabase, profileReady],
  );
  const pendingCount = incoming.data?.filter((loan) => loan.status === "requested" || loan.status === "returnRequested").length ?? 0;

  async function handleAction(action: LoanAction, loanId: string) {
    setSubmittingId(loanId);
    setMessage(null);
    setError(null);
    try {
      const result = await transitionLoan(loanId, action);
      setMessage(actionSuccessMessage(action, result));
      await Promise.all([borrowing.reload(), incoming.reload()]);
    } catch (cause) {
      setError(humanError(cause, "Could not update the loan"));
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <section className="listing-manager loan-workspace" id="workshop" aria-labelledby="workshop-title">
      <div className="section-heading">
        <div>
          <p className="sample-label">Your workshop</p>
          <h2 id="workshop-title">Manage the loop</h2>
        </div>
        <p className="catalog-note">Publish tools, track what you borrow, and respond to requests for your own listings.</p>
      </div>

      {pendingCount > 0 && (
        <div className="pending-summary" role="status" data-pending-count={pendingCount}>
          <strong>{pendingCount}</strong>{" "}
          {pendingCount === 1 ? "action is" : "actions are"} waiting for your review.
          <button className="link-action" type="button" onClick={() => onTabChange("incoming")}>
            Review now
          </button>
        </div>
      )}

      <div className="workshop-tabs" role="tablist" aria-label="Workshop views">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            className="filter-button"
            onClick={() => {
              onTabChange(tab.id);
              setMessage(null);
              setError(null);
            }}
          >
            {tab.label}
            {tab.id === "incoming" && pendingCount > 0 && (
              <span className="tab-badge" data-pending-count={pendingCount} aria-hidden="true">{pendingCount}</span>
            )}
          </button>
        ))}
      </div>

      {message && <p className="form-success workspace-message" role="status">{message}</p>}
      {error && <p className="form-error workspace-message" role="alert">{error}</p>}

      <div id={`panel-${activeTab}`} role="tabpanel">
        {activeTab === "listings" && <ListingManager profileReady={profileReady} />}
        {activeTab === "borrowing" && (
          <LoanList
            role="borrower"
            loans={!profileReady || borrowing.loading ? undefined : borrowing.data ?? []}
            submittingId={submittingId}
            onAction={handleAction}
            emptyMessage="Request a tool from the public shelf; it will appear here with its next step."
          />
        )}
        {activeTab === "incoming" && (
          <LoanList
            role="lender"
            loans={!profileReady || incoming.loading ? undefined : incoming.data ?? []}
            submittingId={submittingId}
            onAction={handleAction}
            emptyMessage="When a neighbor requests one of your tools, you can approve or reject it here."
          />
        )}
      </div>
    </section>
  );
}
