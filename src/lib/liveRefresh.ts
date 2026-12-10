/**
 * Live-update plumbing for the browser data layer.
 *
 * Ruling (supabase-postgres-port / 2026-12-10 interface freeze): Realtime is
 * an INVALIDATION SIGNAL ONLY. The `loans` table is published on
 * `supabase_realtime`; a change nudges every open query to refetch. The
 * authoritative freshness guarantee is the polling + visibility fallback in
 * useRemoteData (10 s interval, well inside the 15 s badge requirement), so
 * nothing breaks when Realtime is not configured or the channel fails.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const INVALIDATE_EVENT = "lendloop:invalidate";
export const POLL_INTERVAL_MS = 10_000;

/** Ask every mounted remote-data consumer to refetch. */
export function invalidateRemoteData(target: Pick<EventTarget, "dispatchEvent"> = window): void {
  target.dispatchEvent(new Event(INVALIDATE_EVENT));
}

/**
 * Subscribe to loan changes as an invalidation hint. Never throws: any
 * failure (Realtime not configured, channel error) is logged and the polling
 * fallback carries on. Returns an unsubscribe function.
 */
export function startRealtimeInvalidation(
  client: Pick<SupabaseClient, "channel" | "removeChannel">,
  target: Pick<EventTarget, "dispatchEvent"> = window,
): () => void {
  try {
    const channel = client
      .channel("lendloop-loan-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "loans" }, () => {
        invalidateRemoteData(target);
      })
      .subscribe((status, err) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn(
            `realtime invalidation channel ${status}; polling fallback remains active`,
            err ?? "",
          );
        }
      });
    return () => {
      void client.removeChannel(channel);
    };
  } catch (error) {
    console.warn(
      "realtime invalidation unavailable; polling fallback remains active",
      error instanceof Error ? error.message : error,
    );
    return () => {};
  }
}
