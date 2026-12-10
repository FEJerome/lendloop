/**
 * Framework-free remote-data controller behind the useRemoteData hook.
 *
 * Freshness strategy (interface freeze 2026-12-10, ruling 5):
 * - immediate load on start;
 * - polling every `pollIntervalMs` (default 10 s — inside the 15 s
 *   pending-badge requirement) whether or not Realtime exists;
 * - refetch on `visibilitychange` when the page becomes visible;
 * - refetch on the shared invalidation event (Realtime nudges land here).
 *
 * Kept free of React so the polling/visibility/invalidation behavior — and
 * its failure modes — are directly unit-testable with fake timers.
 */

import { INVALIDATE_EVENT, POLL_INTERVAL_MS } from "@/lib/liveRefresh";
import { humanError } from "@/lib/errors";

export type RemoteDataState<T> = {
  data: T | undefined;
  error: string | null;
  /** True until the first load settles; matches the old `data === undefined` UX. */
  loading: boolean;
};

export type RemoteDataControllerOptions = {
  pollIntervalMs?: number;
  /** Window-like event source for the invalidation event. */
  events?: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  /** Document-like visibility source; pass null to disable the visibility refetch. */
  visibility?: {
    visibilityState: string;
    addEventListener: (type: string, listener: () => void) => void;
    removeEventListener: (type: string, listener: () => void) => void;
  } | null;
};

export type RemoteDataController<T> = {
  getState(): RemoteDataState<T>;
  subscribe(listener: () => void): () => void;
  start(): void;
  stop(): void;
  reload(): Promise<void>;
};

export function createRemoteDataController<T>(
  fetcher: () => Promise<T>,
  options: RemoteDataControllerOptions = {},
): RemoteDataController<T> {
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const events = options.events ?? (typeof window !== "undefined" ? window : null);
  const visibility = options.visibility === undefined
    ? (typeof document !== "undefined" ? document : null)
    : options.visibility;

  let state: RemoteDataState<T> = { data: undefined, error: null, loading: true };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight: Promise<void> | null = null;
  let stopped = true;
  let generation = 0;

  function emit() {
    for (const listener of listeners) listener();
  }

  async function load(): Promise<void> {
    if (stopped) return;
    if (inFlight) return inFlight;
    const myGeneration = generation;
    inFlight = (async () => {
      try {
        const data = await fetcher();
        if (stopped || myGeneration !== generation) return;
        state = { data, error: null, loading: false };
      } catch (cause) {
        if (stopped || myGeneration !== generation) return;
        // Keep showing the last good data; surface the error alongside it.
        state = { ...state, error: humanError(cause, "Could not load the latest data"), loading: false };
      }
      emit();
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function onVisibility() {
    if (visibility && visibility.visibilityState === "visible") void load();
  }

  function onInvalidate() {
    void load();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (!stopped) return;
      stopped = false;
      generation += 1; // invalidate any stale in-flight result from a previous run
      void load();
      // The polling fallback is unconditional: it must keep badges and lists
      // fresh within 15 s even when Realtime is not configured at all.
      timer = setInterval(() => void load(), pollIntervalMs);
      events?.addEventListener(INVALIDATE_EVENT, onInvalidate);
      visibility?.addEventListener("visibilitychange", onVisibility);
    },
    stop() {
      stopped = true;
      generation += 1;
      if (timer !== null) clearInterval(timer);
      timer = null;
      events?.removeEventListener(INVALIDATE_EVENT, onInvalidate);
      visibility?.removeEventListener("visibilitychange", onVisibility);
    },
    reload: load,
  };
}
