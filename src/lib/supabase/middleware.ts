/**
 * Supabase session plumbing for Next.js middleware.
 *
 * This is the standard @supabase/ssr middleware pattern: refresh the auth
 * token, forward refreshed cookies on both the request (so downstream server
 * code sees the fresh session) and the response (so the browser stores it).
 * Middleware is session plumbing only — never the authorization boundary;
 * RLS and the RPCs enforce access.
 */

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    // Loud failure: an app that cannot refresh sessions must not silently
    // degrade into anonymous request handling.
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are not configured",
    );
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Refresh the session if expired; the return value is intentionally unused —
  // authorization decisions belong to RLS/RPCs, not middleware.
  await supabase.auth.getUser();

  return response;
}
