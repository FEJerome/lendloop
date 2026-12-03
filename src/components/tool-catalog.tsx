"use client";

import { Show } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { useState } from "react";
import type { Doc } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { categories, conditionLabels, type ToolCategory } from "@/data/categories";
import { ToolIcon, type ToolKind } from "@/components/tool-icon";
import { LoanRequestForm } from "@/components/loan-request-form";

const filters = ["All tools", ...categories] as const;
type Filter = (typeof filters)[number];
type PublicListing = Pick<Doc<"listings">, "_id" | "name" | "category" | "condition" | "description" | "status">;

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

function SignedInListingAction({ listing, onRequest }: { listing: PublicListing; onRequest: () => void }) {
  const currentUser = useQuery(api.users.current, {});
  const mine = useQuery(api.listings.listMine, currentUser ? {} : "skip");
  const borrowing = useQuery(api.loans.listBorrowing, currentUser ? {} : "skip");
  if (currentUser === undefined || (currentUser && (mine === undefined || borrowing === undefined))) {
    return <button className="secondary-action request-action" type="button" disabled>Preparing…</button>;
  }
  if (mine?.some((item) => item._id === listing._id)) {
    return <span className="owner-label">Your listing</span>;
  }
  const activeLoan = borrowing?.find((loan) =>
    loan.listingId === listing._id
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
  const [activeFilter, setActiveFilter] = useState<Filter>("All tools");
  const [requestListing, setRequestListing] = useState<PublicListing | null>(null);
  const listings = useQuery(
    api.listings.listPublic,
    activeFilter === "All tools" ? {} : { category: activeFilter as ToolCategory },
  );

  return (
    <section className="catalog" id="tools" aria-labelledby="catalog-title">
      <div className="section-heading">
        <div>
          <p className="sample-label">Live catalog · Convex</p>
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
        {listings === undefined
          ? "Loading tools…"
          : `Showing ${listings.length} ${listings.length === 1 ? "tool" : "tools"}`}
      </p>

      <div className="tool-list">
        {listings !== undefined && listings.length === 0 ? (
          <div className="empty-state">
            <h3>No tools here yet.</h3>
            <p>Try another category, or sign in to lend the first one.</p>
          </div>
        ) : listings?.map((listing) => (
          <article className="tool-row" key={listing._id} data-listing-id={listing._id}>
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
              <Show when="signed-in">
                <SignedInListingAction listing={listing} onRequest={() => setRequestListing(listing)} />
              </Show>
            </div>
          </article>
        ))}
      </div>
      {requestListing && <LoanRequestForm listing={requestListing} onClose={() => setRequestListing(null)} />}
    </section>
  );
}
