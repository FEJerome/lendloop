/**
 * Deterministic fakes for the browser-side Supabase client surface used by
 * src/lib/queries.ts (rpc + the listings table select chain). These fakes do
 * NOT prove anything about PostgreSQL/RLS — that evidence lives in the
 * database slice's live suites (tests/db). They pin the frontend's request
 * shapes, argument names, and error/mapping semantics.
 */

export type FakeRpcResult = {
  data?: unknown;
  error?: { message: string; code?: string } | null;
};

export type FakeRpcCall = { fn: string; args: unknown };

export function createFakeRpcClient(handlers: Record<string, (args: unknown) => FakeRpcResult>) {
  const calls: FakeRpcCall[] = [];
  const client = {
    calls,
    async rpc(fn: string, args?: unknown): Promise<FakeRpcResult> {
      calls.push({ fn, args });
      const handler = handlers[fn];
      if (!handler) throw new Error(`Unexpected RPC call: ${fn}`);
      return handler(args);
    },
  };
  return client;
}

export type FakeTableCall = {
  table: string;
  select?: string;
  filters: { op: "eq" | "is"; column: string; value: unknown }[];
};

/**
 * Fake for the PostgREST fluent chain
 * `from("listings").select(cols).eq(...).is(...)` — records the chain and
 * resolves with the configured rows. The filter functions do NOT filter;
 * tests assert on the recorded call shape instead (the database applies the
 * real filtering, covered by the DB slice).
 */
export function createFakeTableClient(result: { rows: unknown[]; error?: { message: string } | null }) {
  const calls: FakeTableCall[] = [];
  const client = {
    calls,
    from(table: string) {
      const call: FakeTableCall = { table, filters: [] };
      calls.push(call);
      const builder = {
        select(columns: string) {
          call.select = columns;
          return builder;
        },
        eq(column: string, value: unknown) {
          call.filters.push({ op: "eq", column, value });
          return builder;
        },
        is(column: string, value: unknown) {
          call.filters.push({ op: "is", column, value });
          return builder;
        },
        then(onFulfilled: (value: { data: unknown[]; error: { message: string } | null }) => unknown) {
          return Promise.resolve({ data: result.rows, error: result.error ?? null }).then(onFulfilled);
        },
      };
      return builder;
    },
  };
  return client;
}

/** Minimal EventTarget+document harness for remoteData controller tests. */
export function createFakeBrowserEnv() {
  const events = new EventTarget();
  const visibility = {
    visibilityState: "visible",
    listeners: new Set<() => void>(),
    addEventListener(_type: string, listener: () => void) {
      this.listeners.add(listener);
    },
    removeEventListener(_type: string, listener: () => void) {
      this.listeners.delete(listener);
    },
    set(state: "visible" | "hidden") {
      this.visibilityState = state;
      for (const listener of [...this.listeners]) listener();
    },
  };
  return { events, visibility };
}
