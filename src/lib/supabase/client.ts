/**
 * Browser-side Supabase client (user-scoped, anon/publishable key).
 *
 * Used by the React provider and all ordinary reads + user-scoped RPCs.
 * Follows the @supabase/ssr browser pattern: the session is persisted in
 * cookies so the Next.js server (middleware, route handlers) sees the same
 * session. The service-role key is never referenced here.
 */

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

function publicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && anonKey) return { url, anonKey };
  if (process.env.NODE_ENV === "production") {
    // Static prerendering must work before real env values are filled in
    // (clean-clone builds, CI). The .invalid TLD can never resolve, so a
    // misconfigured runtime fails fast on its first request instead of
    // silently talking to a real project.
    return { url: "https://placeholder.invalid", anonKey: "placeholder-anon-key" };
  }
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are missing. " +
      "Copy .env.example to .env.local and fill in your local Supabase stack values.",
  );
}

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient {
  if (!browserClient) {
    const { url, anonKey } = publicEnv();
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}
