"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";

function createConvexClient(): ConvexReactClient {
  try {
    return new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
  } catch {
    if (process.env.NODE_ENV === "production") {
      // Static prerendering must work before real env values are filled in
      // (clean-clone builds, CI). The .invalid TLD can never resolve, so a
      // misconfigured runtime fails fast on its first query instead of
      // silently talking to a real deployment.
      return new ConvexReactClient("https://placeholder.invalid");
    }
    throw new Error(
      "NEXT_PUBLIC_CONVEX_URL is missing or not an absolute URL. " +
        "Copy .env.example to .env.local and fill in your own Convex development URL.",
    );
  }
}

const convex = createConvexClient();

export function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}
