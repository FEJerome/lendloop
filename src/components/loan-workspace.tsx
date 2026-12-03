"use client";

import { Show } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import type { Doc } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { humanError } from "@/lib/errors";
import { loanCompletionMessage, RETURN_REQUESTED_MESSAGE } from "@/lib/loan-feedback";
import { ListingManager } from "@/components/listing-manager";
import { LoanList, type LoanAction } from "@/components/loan-list";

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

export function LoanWorkspace({ activeTab, onTabChange }: Props) {
  return (
    <Show when="signed-in">
      <LoanWorkspaceInner activeTab={activeTab} onTabChange={onTabChange} />
    </Show>
  );
}

function LoanWorkspaceInner({ activeTab, onTabChange }: Props) {
  const ensureUser = useMutation(api.users.ensure);
  const approve = useMutation(api.loans.approve);
  const reject = useMutation(api.loans.reject);
  const cancel = useMutation(api.loans.cancel);
  const requestReturn = useMutation(api.loans.requestReturn);
  const markReturned = useMutation(api.loans.markReturned);
  const confirmReturned = useMutation(api.loans.confirmReturned);
  const [profileReady, setProfileReady] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const borrowing = useQuery(api.loans.listBorrowing, profileReady ? {} : "skip");
  const incoming = useQuery(api.loans.listIncoming, profileReady ? {} : "skip");
  const pendingCount = incoming?.filter((loan) => loan.status === "requested" || loan.status === "returnRequested").length ?? 0;

  useEffect(() => {
    let active = true;
    ensureUser()
      .then(() => { if (active) setProfileReady(true); })
      .catch((cause: unknown) => {
        if (active) setError(humanError(cause, "Could not initialize your profile"));
      });
    return () => { active = false; };
  }, [ensureUser]);

  async function handleAction(action: LoanAction, loanId: Doc<"loans">["_id"]) {
    setSubmittingId(loanId);
    setMessage(null);
    setError(null);
    try {
      if (action === "approve") {
        const result = await approve({ loanId });
        const autoNote = result.autoRejectedCount > 0
          ? ` ${result.autoRejectedCount} conflicting ${result.autoRejectedCount === 1 ? "request was" : "requests were"} automatically rejected.`
          : "";
        setMessage(`Loan approved.${autoNote} This tool is unavailable until it is returned or cancelled.`);
      } else if (action === "reject") {
        await reject({ loanId });
        setMessage("Request rejected. The listing remains available to other neighbors.");
      } else if (action === "cancel") {
        const result = await cancel({ loanId });
        setMessage(loanCompletionMessage("cancel", result.availabilityRestored));
      } else if (action === "requestReturn") {
        await requestReturn({ loanId });
        setMessage(RETURN_REQUESTED_MESSAGE);
      } else if (action === "confirmReturned") {
        const result = await confirmReturned({ loanId });
        setMessage(loanCompletionMessage("return", result.availabilityRestored));
      } else {
        const result = await markReturned({ loanId });
        setMessage(loanCompletionMessage("return", result.availabilityRestored));
      }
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
            loans={borrowing}
            submittingId={submittingId}
            onAction={handleAction}
            emptyMessage="Request a tool from the public shelf; it will appear here with its next step."
          />
        )}
        {activeTab === "incoming" && (
          <LoanList
            role="lender"
            loans={incoming}
            submittingId={submittingId}
            onAction={handleAction}
            emptyMessage="When a neighbor requests one of your tools, you can approve or reject it here."
          />
        )}
      </div>
    </section>
  );
}
