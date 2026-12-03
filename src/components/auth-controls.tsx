"use client";

import { ClerkLoading, Show, SignInButton, UserButton } from "@clerk/nextjs";

export function AuthControls() {
  return (
    <div className="auth-controls">
      <ClerkLoading>
        <button className="sign-in-button" type="button" disabled>Preparing sign in…</button>
      </ClerkLoading>
      <Show when="signed-out">
        <SignInButton mode="modal">
          <button className="sign-in-button" type="button">
            Sign in to lend or borrow
          </button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <UserButton />
      </Show>
    </div>
  );
}
