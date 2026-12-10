"use client";

/**
 * React binding for createRemoteDataController. Components get
 * `{ data, error, loading, reload }`; freshness comes from polling +
 * visibilitychange + the Realtime invalidation signal, so the 15-second
 * pending-badge requirement never depends on Realtime being configured.
 */

import { useEffect, useMemo, useSyncExternalStore, type DependencyList } from "react";
import {
  createRemoteDataController,
  type RemoteDataState,
} from "@/lib/remoteData";

export function useRemoteData<T>(
  fetcher: () => Promise<T>,
  deps: DependencyList,
): RemoteDataState<T> & { reload: () => Promise<void> } {
  // `deps` is the caller's explicit dependency list for the fetcher closure.
  const controller = useMemo(() => createRemoteDataController(fetcher), deps); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);

  const { subscribe, getState } = useMemo(
    () => ({
      subscribe: (listener: () => void) => controller.subscribe(listener),
      getState: () => controller.getState(),
    }),
    [controller],
  );

  const state = useSyncExternalStore(subscribe, getState, getState);
  return { ...state, reload: controller.reload };
}
