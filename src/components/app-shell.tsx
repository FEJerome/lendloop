"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthControls } from "@/components/auth-controls";
import { LoanWorkspace, type WorkshopTab } from "@/components/loan-workspace";
import { ToolCatalog } from "@/components/tool-catalog";
import { ToolIcon } from "@/components/tool-icon";
import { useSession } from "@/components/supabase-provider";
import { listIncomingRequests } from "@/lib/queries";
import { useRemoteData } from "@/lib/useRemoteData";
import { SHOW_MY_REQUESTS_EVENT } from "@/lib/workshop-events";

type View = "browse" | "workshop";

function LoopMark() {
  return (
    <svg className="loop-mark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path d="M10 12h14a7 7 0 0 1 0 14H12a7 7 0 0 1-7-7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="m10 5-6 7 6 7M26 20l6 7-6 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Actionable items for the lender: new requests AND returns awaiting confirmation. */
function usePendingReviewCount() {
  const { supabase, status } = useSession();
  const signedIn = status === "signed-in";
  const { data } = useRemoteData(
    () => (signedIn ? listIncomingRequests(supabase) : Promise.resolve([])),
    [supabase, signedIn],
  );
  return data?.filter((loan) => loan.status === "requested" || loan.status === "returnRequested").length ?? 0;
}

function GlobalPendingReview({ onReview }: { onReview: () => void }) {
  const pendingCount = usePendingReviewCount();
  if (pendingCount === 0) return null;
  return (
    <div className="pending-summary pending-summary-global" role="status" data-pending-count={pendingCount}>
      <strong>{pendingCount}</strong>{" "}
      {pendingCount === 1 ? "action is" : "actions are"} waiting for your review.
      <button className="link-action" type="button" onClick={onReview}>Review now</button>
    </div>
  );
}

function NavPendingBadge() {
  const pendingCount = usePendingReviewCount();
  if (pendingCount === 0) return null;
  return (
    <span className="tab-badge" data-pending-count={pendingCount} aria-label={`${pendingCount} pending actions`}>
      {pendingCount}
    </span>
  );
}

function AdminNavLink() {
  const { profile } = useSession();
  if (profile?.role !== "admin") return null;
  return (
    <Link className="nav-item" href="/admin">
      Admin
    </Link>
  );
}

function BrowseView() {
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Borrow what you need.<br />Lend what you don’t.</h1>
          <p className="hero-intro">
            The ladder you need twice a year should not live in your cupboard forever. Put useful things back into circulation, close to home.
          </p>
          <div className="hero-actions">
            <a className="primary-action" href="#tools">Browse the tool shelf</a>
          </div>
          <p className="auth-note">Sign in to create a listing. Public shelves never show owner details.</p>
        </div>

        <div className="pegboard" role="img" aria-label="A cordless drill on a neighborhood lending board">
          <div className="board-note">Ready for another weekend</div>
          <ToolIcon kind="drill" className="hero-tool" />
          <div className="loan-ticket">
            <span>On the loop</span>
            <strong>Use it. Return it.</strong>
            <p>Then someone else gets a turn.</p>
          </div>
        </div>
      </section>

      <ToolCatalog />

      <section className="loop-steps" aria-labelledby="loop-title">
        <h2 id="loop-title">A tool’s second shift</h2>
        <ol>
          <li><span>01</span><strong>List what sits idle</strong><p>Add the condition and a useful description.</p></li>
          <li><span>02</span><strong>Agree on the loan</strong><p>Choose dates, then approve the request.</p></li>
          <li><span>03</span><strong>Return it to the loop</strong><p>Mark it returned and make it available again.</p></li>
        </ol>
      </section>
    </>
  );
}

export function AppShell() {
  const { status } = useSession();
  const [view, setView] = useState<View>("browse");
  const [workshopTab, setWorkshopTab] = useState<WorkshopTab>("listings");
  const signedIn = status === "signed-in";

  useEffect(() => {
    const showWorkshop = () => {
      setWorkshopTab("borrowing");
      setView("workshop");
    };
    window.addEventListener(SHOW_MY_REQUESTS_EVENT, showWorkshop);
    return () => window.removeEventListener(SHOW_MY_REQUESTS_EVENT, showWorkshop);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  // Signing out while in the workshop view drops back to the public shelf.
  useEffect(() => {
    if (!signedIn && view === "workshop") setView("browse");
  }, [signedIn, view]);

  return (
    <>
      <header className="site-header">
        <Link className="brand" href="/" aria-label="LendLoop home">
          <LoopMark />
          <span>LendLoop</span>
        </Link>
        <AuthControls />
      </header>

      <div className="app-frame">
        <nav className="primary-nav" aria-label="Primary">
          <button
            type="button"
            className="nav-item"
            aria-current={view === "browse" ? "page" : undefined}
            onClick={() => setView("browse")}
          >
            Browse tools
          </button>
          {signedIn && (
            <>
              <button
                type="button"
                className="nav-item"
                aria-current={view === "workshop" ? "page" : undefined}
                onClick={() => setView("workshop")}
              >
                My workshop
                <NavPendingBadge />
              </button>
              <AdminNavLink />
            </>
          )}
        </nav>

        <main className="app-main">
          {view === "browse" ? (
            <>
              {signedIn && (
                <GlobalPendingReview
                  onReview={() => {
                    setWorkshopTab("incoming");
                    setView("workshop");
                  }}
                />
              )}
              <BrowseView />
            </>
          ) : (
            <LoanWorkspace activeTab={workshopTab} onTabChange={setWorkshopTab} />
          )}
        </main>
      </div>

      <footer className="site-footer">
        <Link className="brand footer-brand" href="/"><LoopMark /><span>LendLoop</span></Link>
        <p>Good tools should spend more time in use than in storage.</p>
      </footer>
    </>
  );
}
