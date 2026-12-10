import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";
import { getSupabaseEnv } from "./env";

export const TEST_USER_NAMES = ["lender", "borrower", "borrower2", "outsider", "admin"] as const;
export type TestUserName = (typeof TEST_USER_NAMES)[number];

export type TestUser = {
  name: TestUserName;
  id: string;
  email: string;
  displayName: string;
  accessToken: string;
};

export type TestContext = {
  users: Record<TestUserName, TestUser>;
};

const CONTEXT_DIR = path.join(process.cwd(), "node_modules", ".cache", "lendloop-db-tests");
const CONTEXT_PATH = path.join(CONTEXT_DIR, "context.json");

export const TEST_USER_PASSWORD = "lendloop-local-test-password";

export function testEmail(name: TestUserName): string {
  return `${name}@lendloop.test`;
}

export function testDisplayName(name: TestUserName): string {
  return `Test ${name[0].toUpperCase()}${name.slice(1)}`;
}

export function writeContext(context: TestContext): void {
  mkdirSync(CONTEXT_DIR, { recursive: true });
  writeFileSync(CONTEXT_PATH, JSON.stringify(context, null, 2));
}

let cachedContext: TestContext | null = null;

export function loadContext(): TestContext {
  if (cachedContext) return cachedContext;
  cachedContext = JSON.parse(readFileSync(CONTEXT_PATH, "utf8")) as TestContext;
  return cachedContext;
}

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const;

/** PostgREST/GoTrue client with no user JWT: role `anon`. */
export function anonClient(): SupabaseClient {
  const env = getSupabaseEnv();
  return createClient(env.url, env.anonKey, clientOptions);
}

/** Client carrying the service-role key. Server-side tests/bootstrap only. */
export function serviceClient(): SupabaseClient {
  const env = getSupabaseEnv();
  return createClient(env.url, env.serviceRoleKey, clientOptions);
}

/**
 * Client carrying a real GoTrue-issued user JWT (obtained in globalSetup via
 * auth.signInWithPassword). PostgREST executes as role `authenticated` with
 * auth.uid() = the user's auth.users id.
 */
export function userClient(name: TestUserName): SupabaseClient {
  const env = getSupabaseEnv();
  const user = loadContext().users[name];
  return createClient(env.url, env.anonKey, {
    ...clientOptions,
    global: { headers: { Authorization: `Bearer ${user.accessToken}` } },
  });
}

/** Raw SQL as the postgres superuser, for schema assertions and fixtures. */
export async function pgQuery<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const env = getSupabaseEnv();
  const client = new pg.Client({ connectionString: env.dbUrl });
  await client.connect();
  try {
    const result = await client.query(sql, params);
    return result.rows as T[];
  } finally {
    await client.end();
  }
}

/** Same, returning the full error when the statement is expected to fail. */
export async function pgQueryRaw(sql: string, params: unknown[] = []) {
  const env = getSupabaseEnv();
  const client = new pg.Client({ connectionString: env.dbUrl });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** UTC date-only string n days after today (mirrors the app date rules). */
export function todayPlus(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return toUtcDateString(date);
}

export type RpcResult<T = unknown> = {
  data: T | null;
  error: { message: string; code?: string } | null;
};

/** Run an RPC and return the raw { data, error } pair for assertions. */
export async function rpc<T = unknown>(
  client: SupabaseClient,
  fn: string,
  args: Record<string, unknown> = {},
): Promise<RpcResult<T>> {
  const { data, error } = await client.rpc(fn, args);
  return { data: data as T | null, error };
}
