import { execFileSync } from "node:child_process";

export type SupabaseTestEnv = {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  dbUrl: string;
};

let cached: SupabaseTestEnv | null = null;

/**
 * Resolves the local Supabase stack connection details.
 *
 * Preferred: environment variables SUPABASE_URL, SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL (e.g. exported from the local
 * gitignored .env.local).
 *
 * Fallback: `supabase status -o json` (requires the Supabase CLI on PATH and a
 * running stack). Keys are NEVER hardcoded here.
 */
export function getSupabaseEnv(): SupabaseTestEnv {
  if (cached) return cached;

  const fromProcess: SupabaseTestEnv = {
    url: process.env.SUPABASE_URL ?? "",
    anonKey: process.env.SUPABASE_ANON_KEY ?? "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    dbUrl: process.env.SUPABASE_DB_URL ?? "",
  };
  if (fromProcess.url && fromProcess.anonKey && fromProcess.serviceRoleKey && fromProcess.dbUrl) {
    cached = fromProcess;
    return cached;
  }

  try {
    const out = execFileSync("supabase", ["status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const status = JSON.parse(out) as Record<string, string>;
    cached = {
      url: status.API_URL,
      anonKey: status.ANON_KEY,
      serviceRoleKey: status.SERVICE_ROLE_KEY,
      dbUrl: status.DB_URL,
    };
    if (cached.url && cached.anonKey && cached.serviceRoleKey && cached.dbUrl) {
      return cached;
    }
  } catch {
    // fall through to the explicit error below
  }

  throw new Error(
    "Supabase test environment is not configured. Either export SUPABASE_URL, " +
      "SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_DB_URL, or run " +
      "the tests with the Supabase CLI on PATH and a running local stack " +
      "(`supabase start`). See docs/supabase-database.md.",
  );
}
