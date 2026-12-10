"use client";

import { useState } from "react";
import { categories, conditionLabels, type ToolCategory } from "@/data/categories";
import { ToolIcon, type ToolKind } from "@/components/tool-icon";
import { LoanRequestForm } from "@/components/loan-request-form";
import { useSession } from "@/components/supabase-provider";
import { listMyBorrowing, listMyListings, listPublicListings } from "@/lib/queries";
import { useRemoteData } from "@/lib/useRemoteData";
import type { LoanView, MyListing, PublicListing } from "@/lib/loanViews";

const filters = ["All tools", ...categories] as const;
type Filter = (typeof filters)[number];

function iconForTool(name: string): ToolKind {
  const normalized = name.toLowerCase();
  if (normalized.includes("ladder")) return "ladder";
  if (normalized.includes("mower")) return "mower";
  if (normalized.includes("washer")) return "washer";
  if (normalized.includes("sewing")) return "sewing";
  if (normalized.includes("stove")) return "stove";
  if (normalized.includes("drill")) return "drill";
  return "tool";
}

type ListingActionProps = {
  listing: PublicListing;
  myListings: MyListing[] | undefined;
  borrowing: LoanView[] | undefined;
  onRequest: () => void;
};

function SignedInListingAction({ listing, myListings, borrowing, onRequest }: ListingActionProps) {
  if (myListings === undefined || borrowing === undefined) {
    return <button className="secondary-action request-action" type="button" disabled>Preparing…</button>;
  }
  if (myListings.some((item) => item.id === listing.id)) {
    return <span className="owner-label">Your listing</span>;
  }
  const activeLoan = borrowing.find((loan) =>
    loan.listingId === listing.id
    && (loan.status === "requested" || loan.status === "approved" || loan.status === "returnRequested"));
  if (activeLoan) {
    const label = activeLoan.status === "requested"
      ? "Requested"
      : activeLoan.status === "approved"
        ? "On loan"
        : "Return pending";
    return <span className="owner-label">{label}</span>;
  }
  return <button className="secondary-action request-action" type="button" onClick={onRequest}>Request this tool</button>;
}

export function ToolCatalog() {
  const { supabase, status } = useSession();
  const signedIn = status === "signed-in";
  const [activeFilter, setActiveFilter] = useState<Filter>("All tools");
  const [requestListing, setRequestListing] = useState<PublicListing | null>(null);
  const category = activeFilter === "All tools" ? undefined : (activeFilter as ToolCategory);
  const { data: listings, loading } = useRemoteData(
    () => listPublicListings(supabase, category),
    [supabase, category],
  );
  // One shared pair of owner/borrower queries for every card's action slot;
  // undefined while anonymous (RPCs would reject) so cards show "Preparing…"
  // only in the brief signed-in loading window.
  const mine = useRemoteData(
    () => (signedIn ? listMyListings(supabase) : Promise.resolve(undefined)),
    [supabase, signedIn],
  );
  const borrowing = useRemoteData(
    () => (signedIn ? listMyBorrowing(supabase) : Promise.resolve(undefined)),
    [supabase, signedIn],
  );

  return (
    <section className="catalog" id="tools" aria-labelledby="catalog-title">
      <div className="section-heading">
        <div>
          <p className="sample-label">Live catalog · Supabase</p>
          <h2 id="catalog-title">The neighborhood shelf</h2>
        </div>
        <p className="catalog-note">
          Live public fields only. Owner details stay private; sign in to put your own tools on the shelf.
        </p>
      </div>

      <div className="filter-bar" aria-label="Filter tools by category">
        {filters.map((filter) => (
          <button
            className="filter-button"
            type="button"
            key={filter}
            aria-pressed={activeFilter === filter}
            onClick={() => setActiveFilter(filter)}
          >
            {filter}
          </button>
        ))}
      </div>

      <p className="result-count" aria-live="polite">
        {loading || listings === undefined
          ? "Loading tools…"
          : `Showing ${listings.length} ${listings.length === 1 ? "tool" : "tools"}`}
      </p>

      <div className="tool-list">
        {!loading && listings !== undefined && listings.length === 0 ? (
          <div className="empty-state">
            <h3>No tools here yet.</h3>
            <p>Try another category, or sign in to lend the first one.</p>
          </div>
        ) : listings?.map((listing) => (
          <article className="tool-row" key={listing.id} data-listing-id={listing.id}>
            <div className="tool-icon-wrap">
              <ToolIcon kind={iconForTool(listing.name)} />
            </div>
            <div className="tool-copy">
              <h3>{listing.name}</h3>
              <p>{listing.description}</p>
            </div>
            <div className="tool-facts">
              <span>{listing.category}</span>
              <span>{conditionLabels[listing.condition]}</span>
            </div>
            <div className="tool-availability">
              <span className="availability">Available</span>
              {signedIn && (
                <SignedInListingAction
                  listing={listing}
                  myListings={mine.data}
                  borrowing={borrowing.data}
                  onRequest={() => setRequestListing(listing)}
                />
              )}
            </div>
          </article>
        ))}
      </div>
      {requestListing && <LoanRequestForm listing={requestListing} onClose={() => setRequestListing(null)} />}
    </section>
  );
}
