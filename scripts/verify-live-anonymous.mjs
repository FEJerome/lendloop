/**
 * BASE-LIVE-ANONYMOUS against the local Supabase stack: the public shelf is
 * reachable with the anon key through exactly the six granted columns, while
 * private columns, select=*, authenticated-only RPCs, and direct writes are
 * denied at the permission layer. Runs against real PostgREST/RLS — nothing
 * is mocked. Requires `.env.local` (npm run verify:live:anonymous loads it).
 */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
assert.ok(supabaseUrl, "NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) is required in .env.local");
assert.ok(anonKey, "NEXT_PUBLIC_SUPABASE_ANON_KEY (or SUPABASE_ANON_KEY) is required in .env.local");

const restBase = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1`;
const anonHeaders = { apikey: anonKey, authorization: `Bearer ${anonKey}` };
const publicFields = ["id", "name", "category", "condition", "description", "status"];
const createdAt = new Date().toISOString();
const runId = createdAt.replaceAll(":", "-");
const evidenceDir = path.join(projectRoot, "test-results", "live-anonymous");
await mkdir(evidenceDir, { recursive: true });

const summary = {
  check: "BASE-LIVE-ANONYMOUS",
  stack: "supabase-postgrest",
  generatedAt: createdAt,
  result: "FAIL",
};

async function expectRejected(label, fetchPromise) {
  const response = await fetchPromise;
  assert.ok(!response.ok, `${label} unexpectedly succeeded with HTTP ${response.status}`);
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

async function rpc(name, body = {}) {
  return await fetch(`${restBase}/rpc/${name}`, {
    method: "POST",
    headers: { ...anonHeaders, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

try {
  // 1. Public shelf: exactly the six granted columns, available rows only.
  const shelf = await fetch(`${restBase}/listings?select=${publicFields.join(",")}`, { headers: anonHeaders });
  assert.ok(shelf.ok, `Public shelf read failed with HTTP ${shelf.status}`);
  const rows = await shelf.json();
  assert.ok(Array.isArray(rows), "Public shelf must return an array");
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), [...publicFields].sort(), "Public response fields drifted");
    assert.equal(row.status, "available", "Public response included an unavailable listing");
  }
  summary.publicRowCount = rows.length;
  summary.publicFieldWhitelist = publicFields;

  // 2. Private columns and select=* are denied at the permission layer.
  for (const column of ["owner_id", "deleted_at", "created_at"]) {
    summary[`${column}Denied`] = await expectRejected(
      `SECURITY FAILURE: anonymous select of ${column}`,
      fetch(`${restBase}/listings?select=id,${column}&limit=1`, { headers: anonHeaders }),
    );
  }
  summary.selectStarDenied = await expectRejected(
    "SECURITY FAILURE: anonymous select=*",
    fetch(`${restBase}/listings?select=*&limit=1`, { headers: anonHeaders }),
  );

  // 3. Anonymous profile read returns null (no ensure step, no leak).
  const profile = await rpc("get_my_profile");
  assert.ok(profile.ok, `get_my_profile failed with HTTP ${profile.status}`);
  assert.equal(await profile.json(), null, "Anonymous get_my_profile must return null");
  summary.currentProfile = null;

  // 4. Authenticated-only RPCs reject anonymous callers.
  summary.listMineRejection = await expectRejected(
    "Anonymous list_my_listings",
    rpc("list_my_listings"),
  );
  summary.loanMutationRejection = await expectRejected(
    "SECURITY FAILURE: anonymous request_loan",
    rpc("request_loan", { p_listing_id: null, p_start_date: null, p_end_date: null }),
  );

  // 5. Direct table writes are denied (state machine cannot be bypassed).
  summary.directInsertDenied = await expectRejected(
    "SECURITY FAILURE: anonymous direct listing insert",
    fetch(`${restBase}/listings`, {
      method: "POST",
      headers: { ...anonHeaders, "content-type": "application/json" },
      body: JSON.stringify({
        owner_id: null,
        name: `Anonymous probe ${runId}`,
        category: "DIY & repair",
        condition: "good",
        description: "Security probe: this listing must never be created.",
      }),
    }),
  );

  summary.result = "PASS";
} catch (error) {
  summary.error = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  const evidencePath = path.join(evidenceDir, `${runId}.json`);
  await writeFile(evidencePath, `${JSON.stringify(summary, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  console.log(JSON.stringify({ ...summary, evidence: path.relative(projectRoot, evidencePath) }, null, 2));
}
