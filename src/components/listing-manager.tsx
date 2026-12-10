"use client";

import { useState } from "react";
import { categories, conditionLabels, type ToolCategory, type ToolCondition } from "@/data/categories";
import { humanError } from "@/lib/errors";
import { createListing, listMyListings } from "@/lib/queries";
import { useRemoteData } from "@/lib/useRemoteData";
import { useSession } from "@/components/supabase-provider";

export function ListingManager({ profileReady }: { profileReady: boolean }) {
  const { supabase } = useSession();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<ToolCategory>("DIY & repair");
  const [condition, setCondition] = useState<ToolCondition>("good");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const listings = useRemoteData(
    () => (profileReady ? listMyListings(supabase) : Promise.resolve(undefined)),
    [supabase, profileReady],
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    setMessage(null);
    setError(null);
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setError("Tool name must be between 2 and 80 characters.");
      return;
    }
    if (trimmedDescription.length < 10 || trimmedDescription.length > 300) {
      setError("Description must be between 10 and 300 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await createListing(supabase, { name, category, condition, description });
      setName("");
      setDescription("");
      setCondition("good");
      setMessage("Listing published. It is now visible on the public shelf and in My listings below.");
      await listings.reload();
    } catch (cause) {
      setError(humanError(cause, "Could not create the listing"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="listings-panel">
      <form className="listing-form" onSubmit={handleSubmit} noValidate>
        <label>
          Tool name
          <input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={80} required placeholder="Cordless drill" />
          <span className="field-hint">2–80 characters, including after trimming.</span>
        </label>
        <label>
          Category
          <select value={category} onChange={(event) => setCategory(event.target.value as ToolCategory)}>
            {categories.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>
          Condition
          <select value={condition} onChange={(event) => setCondition(event.target.value as ToolCondition)}>
            {Object.entries(conditionLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
        <label className="description-field">
          Short description
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} minLength={10} maxLength={300} required rows={3} placeholder="What is included, and what should a borrower know?" />
          <span className="field-hint">10–300 characters. Tell a borrower what is included and what to expect.</span>
        </label>
        <button className="primary-action form-submit" type="submit" disabled={submitting || !profileReady}>
          {submitting ? "Publishing…" : profileReady ? "Publish listing" : "Preparing your profile…"}
        </button>
      </form>

      {message && <p className="form-success" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="my-listings-list">
        <h3>On your shelf</h3>
        {!profileReady || listings.loading ? (
          <p>Loading your listings…</p>
        ) : (listings.data ?? []).length === 0 ? (
          <p>Nothing listed yet. Your first published tool will appear here.</p>
        ) : (
          <ul>
            {(listings.data ?? []).map((listing) => (
              <li key={listing.id}>
                <strong>{listing.name}</strong>
                <span>{listing.category} · {conditionLabels[listing.condition]} · {listing.deletedAt !== null ? "Deleted" : listing.status}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
