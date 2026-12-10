"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthControls } from "@/components/auth-controls";
import { useSession } from "@/components/supabase-provider";
import { humanError } from "@/lib/errors";
import {
  adminGetSettings,
  adminListListings,
  adminListLoans,
  adminListUsers,
  adminSetOverdueReminderMode,
  adminSetTrustedLender,
  adminSoftDeleteListing,
} from "@/lib/queries";
import { useRemoteData } from "@/lib/useRemoteData";

function LoopMark() {
  return (
    <svg className="loop-mark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path d="M10 12h14a7 7 0 0 1 0 14H12a7 7 0 0 1-7-7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="m10 5-6 7 6 7M26 20l6 7-6 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AdminDenied() {
  return (
    <main className="app-main">
      <section className="listing-manager" aria-labelledby="admin-denied-title">
        <div className="empty-state">
          <h2 id="admin-denied-title">Admin access required</h2>
          <p>This area is restricted to LendLoop administrators. If you believe this is a mistake, contact an administrator.</p>
          <Link className="browse-link" href="/">Back to the tool shelf</Link>
        </div>
      </section>
    </main>
  );
}

function AdminDashboardInner() {
  const { supabase } = useSession();
  const loans = useRemoteData(() => adminListLoans(supabase), [supabase]);
  const listings = useRemoteData(() => adminListListings(supabase), [supabase]);
  const users = useRemoteData(() => adminListUsers(supabase), [supabase]);
  const settings = useRemoteData(() => adminGetSettings(supabase), [supabase]);

  const [pendingId, setPendingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"daily" | "once">("daily");

  useEffect(() => {
    if (settings.data) setMode(settings.data.overdueReminderMode);
  }, [settings.data]);

  async function runAction(id: string, action: () => Promise<unknown>, success: string) {
    setPendingId(id);
    setMessage(null);
    setError(null);
    try {
      await action();
      setMessage(success);
      await Promise.all([loans.reload(), listings.reload(), users.reload(), settings.reload()]);
    } catch (cause) {
      setError(humanError(cause, "Could not complete the admin action"));
    } finally {
      setPendingId(null);
    }
  }

  const loading = loans.loading || listings.loading || users.loading || settings.loading;

  return (
    <main className="app-main">
      <section className="listing-manager" aria-labelledby="admin-title">
        <div className="section-heading">
          <div>
            <p className="sample-label">Administration</p>
            <h1 id="admin-title">Admin console</h1>
          </div>
          <p className="catalog-note">Moderate listings, review every loan, and manage lenders and reminders.</p>
        </div>

        {message && <p className="form-success workspace-message" role="status">{message}</p>}
        {error && <p className="form-error workspace-message" role="alert">{error}</p>}
        {loading && <p className="loading-note">Loading admin data…</p>}

        {!loading && settings.data && (
          <section className="admin-section" aria-labelledby="admin-settings-title">
            <h2 id="admin-settings-title">Settings</h2>
            <p className="catalog-note">Global overdue reminder policy.</p>
            <div className="admin-settings" role="radiogroup" aria-label="Overdue reminder mode">
              {(["daily", "once"] as const).map((option) => (
                <label key={option} className="admin-radio">
                  <input
                    type="radio"
                    name="overdue-reminder-mode"
                    value={option}
                    checked={mode === option}
                    onChange={() => setMode(option)}
                  />
                  {option === "daily" ? "Daily reminder" : "Remind once"}
                </label>
              ))}
              <button
                className="form-submit"
                type="button"
                disabled={pendingId !== null || mode === settings.data.overdueReminderMode}
                onClick={() =>
                  runAction("settings", () => adminSetOverdueReminderMode(supabase, mode), `Overdue reminder policy set to ${mode}.`)}
              >
                Save policy
              </button>
            </div>
            {settings.data.updatedAt !== undefined && (
              <p className="catalog-note">Last updated {new Date(settings.data.updatedAt).toISOString().slice(0, 10)}.</p>
            )}
          </section>
        )}

        {!loading && loans.data && (
          <section className="admin-section" aria-labelledby="admin-loans-title">
            <h2 id="admin-loans-title">Loans</h2>
            {loans.data.length === 0 ? (
              <p className="loan-empty">No loans yet.</p>
            ) : (
              <div className="admin-table-scroll"><table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Listing</th>
                    <th scope="col">Borrower</th>
                    <th scope="col">Lender</th>
                    <th scope="col">Dates</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loans.data.map((loan) => (
                    <tr key={loan.id}>
                      <td>{loan.listingName}</td>
                      <td>{loan.borrowerName}</td>
                      <td>{loan.lenderName}</td>
                      <td>{loan.startDate} → {loan.endDate}</td>
                      <td>{loan.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
        )}

        {!loading && listings.data && (
          <section className="admin-section" aria-labelledby="admin-listings-title">
            <h2 id="admin-listings-title">Listings</h2>
            {listings.data.length === 0 ? (
              <p className="loan-empty">No listings yet.</p>
            ) : (
              <div className="admin-table-scroll"><table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Category</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {listings.data.map((listing) => (
                    <tr key={listing.id} data-deleted={listing.deletedAt !== null || undefined}>
                      <td>{listing.name}</td>
                      <td>{listing.category}</td>
                      <td>{listing.ownerName}</td>
                      <td>{listing.deletedAt !== null ? "deleted" : listing.status}</td>
                      <td>
                        {listing.deletedAt === null ? (
                          <button
                            className="link-action"
                            type="button"
                            disabled={pendingId !== null}
                            onClick={() =>
                              runAction(
                                listing.id,
                                () => adminSoftDeleteListing(supabase, listing.id),
                                `“${listing.name}” was removed from the public shelf. History and active loans are retained.`,
                              )}
                          >
                            Soft delete
                          </button>
                        ) : (
                          <span className="catalog-note">Deleted</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
        )}

        {!loading && users.data && (
          <section className="admin-section" aria-labelledby="admin-users-title">
            <h2 id="admin-users-title">Users</h2>
            {users.data.length === 0 ? (
              <p className="loan-empty">No users yet.</p>
            ) : (
              <div className="admin-table-scroll"><table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Role</th>
                    <th scope="col">Trusted lender</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.map((user) => (
                    <tr key={user.id}>
                      <td>{user.displayName}</td>
                      <td>{user.role}</td>
                      <td>
                        <button
                          className="link-action"
                          type="button"
                          disabled={pendingId !== null}
                          aria-pressed={user.trustedLender}
                          onClick={() =>
                            runAction(
                              user.id,
                              () => adminSetTrustedLender(supabase, user.id, !user.trustedLender),
                              user.trustedLender
                                ? `${user.displayName} is no longer a trusted lender.`
                                : `${user.displayName} is now a trusted lender.`,
                            )}
                        >
                          {user.trustedLender ? "Remove trusted" : "Mark trusted"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
        )}
      </section>
    </main>
  );
}

export function AdminDashboard() {
  const { status, profile } = useSession();

  return (
    <>
      <header className="site-header">
        <Link className="brand" href="/" aria-label="LendLoop home">
          <LoopMark />
          <span>LendLoop</span>
        </Link>
        <AuthControls />
      </header>

      <div className="app-frame admin-frame">
        {status === "loading" || (status === "signed-in" && profile === undefined) ? (
          <main className="app-main">
            <p className="loading-note">Checking access…</p>
          </main>
        ) : profile?.role === "admin" ? (
          <AdminDashboardInner />
        ) : (
          <AdminDenied />
        )}
      </div>

      <footer className="site-footer">
        <Link className="brand footer-brand" href="/"><LoopMark /><span>LendLoop</span></Link>
        <p>Good tools should spend more time in use than in storage.</p>
      </footer>
    </>
  );
}
