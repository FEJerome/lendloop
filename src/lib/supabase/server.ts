/**
 * Server-side user-scoped Supabase client for route handlers.
 *
 * Every business RPC runs with the REQUEST'S REAL SESSION (cookies), so
 * PostgreSQL sees the actual `auth.uid()` and RLS keeps its meaning. The
 * service-role key is never used for business calls — it exists only in the
 * HMAC-verified automation endpoints (src/lib/automation/serviceClient.ts).
 */

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function createRouteHandlerClient(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are not configured on the server",
    );
  }
  const cookieStore = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a context that cannot write cookies; middleware
          // refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
