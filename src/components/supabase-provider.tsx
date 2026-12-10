"use client";

/**
 * Supabase session context — the replacement for the Clerk provider and the
 * Convex client provider. One browser client, one auth-state subscription,
 * one profile reader (profiles are created by the database auth trigger —
 * there is no ensure_profile step), and the Realtime invalidation
 * subscription (signal only; polling fallback lives in useRemoteData).
 */

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getMyProfile } from "@/lib/queries";
import { startRealtimeInvalidation } from "@/lib/liveRefresh";
import { useRemoteData } from "@/lib/useRemoteData";
import type { Profile } from "@/lib/loanViews";

export type SessionStatus = "loading" | "anonymous" | "signed-in";

export type SessionContextValue = {
  supabase: SupabaseClient;
  status: SessionStatus;
  user: User | null;
  /** undefined while the profile is loading; null only for anonymous. */
  profile: Profile | null | undefined;
  reloadProfile: () => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SupabaseProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setUser(data.user ?? null);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [supabase]);

  // Realtime is an invalidation signal only; polling covers its absence.
  useEffect(() => startRealtimeInvalidation(supabase), [supabase]);

  const userId = user?.id ?? null;
  const profileQuery = useRemoteData(
    () => (userId ? getMyProfile(supabase) : Promise.resolve(null)),
    [supabase, userId],
  );

  const value = useMemo<SessionContextValue>(() => ({
    supabase,
    status: user === undefined ? "loading" : user === null ? "anonymous" : "signed-in",
    user: user ?? null,
    profile: user ? (profileQuery.loading ? undefined : profileQuery.data ?? null) : null,
    reloadProfile: profileQuery.reload,
  }), [supabase, user, profileQuery.loading, profileQuery.data, profileQuery.reload]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside SupabaseProvider");
  return context;
}
