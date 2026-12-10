import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRemoteDataController } from "@/lib/remoteData";
import { INVALIDATE_EVENT } from "@/lib/liveRefresh";
import { createFakeBrowserEnv } from "../helpers/supabaseFake";

// These tests pin ruling 5 of the interface freeze: Realtime is only an
// invalidation signal; polling + visibilitychange are the always-on fallback
// that keeps badges/lists fresh within 15 seconds.

async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe("LIVE remote-data freshness", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("LIVE-01 loads immediately on start", async () => {
    const env = createFakeBrowserEnv();
    const controller = createRemoteDataController(async () => ["a"], {
      events: env.events,
      visibility: env.visibility,
    });
    controller.start();
    await flush();

    expect(controller.getState()).toEqual({ data: ["a"], error: null, loading: false });
    controller.stop();
  });

  it("LIVE-02 polls on the interval even without any Realtime/invalidation signal", async () => {
    const env = createFakeBrowserEnv();
    let calls = 0;
    const controller = createRemoteDataController(async () => ++calls, {
      pollIntervalMs: 10_000,
      events: env.events,
      visibility: env.visibility,
    });
    controller.start();
    await flush();
    expect(calls).toBe(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls, "Polling fallback must refetch inside the 15 s badge window").toBe(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBe(5);
    controller.stop();
  });

  it("LIVE-03 refetches when the page becomes visible, not when it hides", async () => {
    const env = createFakeBrowserEnv();
    let calls = 0;
    const controller = createRemoteDataController(async () => ++calls, {
      events: env.events,
      visibility: env.visibility,
    });
    controller.start();
    await flush();
    expect(calls).toBe(1);

    env.visibility.set("hidden");
    await flush();
    expect(calls).toBe(1);
    env.visibility.set("visible");
    await flush();
    expect(calls, "visibilitychange back to visible must trigger a refetch").toBe(2);
    controller.stop();
  });

  it("LIVE-04 refetches on the shared invalidation event (the Realtime nudge)", async () => {
    const env = createFakeBrowserEnv();
    let calls = 0;
    const controller = createRemoteDataController(async () => ++calls, {
      events: env.events,
      visibility: env.visibility,
    });
    controller.start();
    await flush();

    env.events.dispatchEvent(new Event(INVALIDATE_EVENT));
    await flush();
    expect(calls, "Invalidation signal did not trigger a refetch").toBe(2);
    controller.stop();
  });

  it("LIVE-05 keeps the last good data and surfaces the error when a fetch fails", async () => {
    const env = createFakeBrowserEnv();
    let shouldFail = false;
    const controller = createRemoteDataController(
      async () => {
        if (shouldFail) throw new Error("permission denied for table listings");
        return ["a"];
      },
      { events: env.events, visibility: env.visibility },
    );
    controller.start();
    await flush();
    expect(controller.getState().data).toEqual(["a"]);

    shouldFail = true;
    await controller.reload();
    const state = controller.getState();
    expect(state.data, "A failed refresh must not blank the current view").toEqual(["a"]);
    expect(state.error).toBe("permission denied for table listings");
    controller.stop();
  });

  it("LIVE-06 stop() cancels polling, listeners, and in-flight writes", async () => {
    const env = createFakeBrowserEnv();
    let calls = 0;
    const controller = createRemoteDataController(async () => ++calls, {
      events: env.events,
      visibility: env.visibility,
    });
    controller.start();
    await flush();
    controller.stop();

    await vi.advanceTimersByTimeAsync(60_000);
    env.events.dispatchEvent(new Event(INVALIDATE_EVENT));
    env.visibility.set("visible");
    await flush();
    expect(calls, "A stopped controller must stay quiet").toBe(1);
  });
});
