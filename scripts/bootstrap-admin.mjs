#!/usr/bin/env node
/**
 * bootstrap-admin.mjs — reproducible, parameterized admin allowlist sync.
 *
 * Aligns public.profiles.role with the ADMIN_SUPABASE_USER_IDS allowlist,
 * the Supabase counterpart of the Convex ADMIN_CLERK_USER_IDS semantics:
 *
 *   - every allowlisted auth.users UUID with an existing profile becomes admin;
 *   - every current admin NOT in the allowlist is demoted to `user`;
 *   - users can never promote themselves: this script is the ONLY promotion
 *     path and requires the service-role key (server-side, never shipped).
 *
 * IMPORTANT: the sync happens when this script runs. It is not a per-request
 * or per-login evaluation. If an allowlisted user registers AFTER the last
 * run, re-run this script to promote them (the auth trigger always creates
 * new profiles with role = 'user').
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     ADMIN_SUPABASE_USER_IDS=uuid1,uuid2 node scripts/bootstrap-admin.mjs
 * or with the gitignored local env file:
 *   npm run bootstrap:admin
 *
 * Never commit real user UUIDs or keys; .env.local is gitignored.
 */
import { createClient } from "@supabase/supabase-js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(message) {
  console.error(`bootstrap-admin: ${message}`);
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) {
  fail("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (service key stays server-side).");
}

const allowlist = (process.env.ADMIN_SUPABASE_USER_IDS ?? "")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);

for (const id of allowlist) {
  if (!UUID_PATTERN.test(id)) {
    fail(`ADMIN_SUPABASE_USER_IDS contains a malformed UUID: ${JSON.stringify(id)}`);
  }
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const { data: profiles, error } = await supabase.from("profiles").select("id, role");
if (error) fail(`failed to read profiles: ${error.message}`);

const knownIds = new Set(profiles.map((profile) => profile.id));
const missing = allowlist.filter((id) => !knownIds.has(id));
for (const id of missing) {
  console.warn(
    `bootstrap-admin: allowlisted id ${id} has no profile yet (user not registered). ` +
      "Re-run this script after their first sign-up to promote them.",
  );
}

const promotions = profiles.filter(
  (profile) => allowlist.includes(profile.id) && profile.role !== "admin",
);
const demotions = profiles.filter(
  (profile) => profile.role === "admin" && !allowlist.includes(profile.id),
);

for (const profile of promotions) {
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ role: "admin" })
    .eq("id", profile.id);
  if (updateError) fail(`failed to promote ${profile.id}: ${updateError.message}`);
  console.log(`bootstrap-admin: promoted ${profile.id} to admin`);
}

for (const profile of demotions) {
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ role: "user" })
    .eq("id", profile.id);
  if (updateError) fail(`failed to demote ${profile.id}: ${updateError.message}`);
  console.log(`bootstrap-admin: demoted ${profile.id} to user (not in allowlist)`);
}

console.log(
  `bootstrap-admin: done. ${allowlist.length} allowlisted, ${promotions.length} promoted, ` +
    `${demotions.length} demoted, ${missing.length} not yet registered.`,
);
