"use client";

/**
 * Email/password auth controls against Supabase Auth.
 *
 * Keeps the original public contract: anonymous visitors see
 * "Sign in to lend or borrow"; signed-in users see who they are and can
 * sign out. Profiles are created by the database auth trigger at sign-up, so
 * the only extra field the form collects is the display name.
 */

import { useEffect, useState } from "react";
import { useSession } from "@/components/supabase-provider";
import { humanError } from "@/lib/errors";

type Mode = "sign-in" | "sign-up";

function AuthDialog({ onClose }: { onClose: () => void }) {
  const { supabase } = useSession();
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) onClose();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose, submitting]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === "sign-in") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        onClose();
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { display_name: displayName.trim() || undefined } },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          onClose();
        } else {
          // Email confirmation is enabled on this stack: no session yet.
          setNotice("Account created. Confirm the email address, then sign in.");
        }
      }
    } catch (cause) {
      setError(humanError(cause, mode === "sign-in" ? "Could not sign in" : "Could not create the account"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="request-dialog auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-dialog-title">
        <button className="dialog-close" type="button" onClick={onClose} aria-label="Close sign in">×</button>
        <p className="sample-label">LendLoop account</p>
        <h2 id="auth-dialog-title">{mode === "sign-in" ? "Sign in" : "Create your account"}</h2>
        <form className="loan-date-form" onSubmit={handleSubmit} noValidate>
          {mode === "sign-up" && (
            <label>
              Display name
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={80}
                placeholder="How neighbors see you"
                autoFocus
              />
              <span className="field-hint">Optional; defaults to the part before @ in your email.</span>
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoFocus={mode === "sign-in"}
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={6}
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            />
            {mode === "sign-up" && <span className="field-hint">At least 6 characters.</span>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          <button className="primary-action" type="submit" disabled={submitting}>
            {submitting
              ? "Working…"
              : mode === "sign-in" ? "Sign in" : "Create account"}
          </button>
          <button
            className="link-action"
            type="button"
            onClick={() => {
              setMode(mode === "sign-in" ? "sign-up" : "sign-in");
              setError(null);
              setNotice(null);
            }}
          >
            {mode === "sign-in" ? "New here? Create an account" : "Already have an account? Sign in"}
          </button>
        </form>
      </section>
    </div>
  );
}

export function AuthControls() {
  const { supabase, status, profile, user } = useSession();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut() {
    setSigningOut(true);
    setError(null);
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
    } catch (cause) {
      setError(humanError(cause, "Could not sign out"));
    } finally {
      setSigningOut(false);
    }
  }

  if (status === "loading") {
    return (
      <div className="auth-controls">
        <button className="sign-in-button" type="button" disabled>Preparing sign in…</button>
      </div>
    );
  }

  if (status === "anonymous") {
    return (
      <div className="auth-controls">
        <button className="sign-in-button" type="button" onClick={() => setDialogOpen(true)}>
          Sign in to lend or borrow
        </button>
        {dialogOpen && <AuthDialog onClose={() => setDialogOpen(false)} />}
      </div>
    );
  }

  return (
    <div className="auth-controls">
      <span className="auth-user-chip">{profile?.displayName ?? user?.email ?? "Neighbor"}</span>
      <button className="sign-in-button" type="button" onClick={handleSignOut} disabled={signingOut}>
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
      {error && <span className="form-error" role="alert">{error}</span>}
    </div>
  );
}
