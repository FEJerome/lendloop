import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

const api = anyApi;

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
assert.ok(convexUrl, "NEXT_PUBLIC_CONVEX_URL is required in .env.local");

const client = new ConvexHttpClient(convexUrl);
const publicFields = ["_id", "name", "category", "condition", "description", "status"];
const createdAt = new Date().toISOString();
const runId = createdAt.replaceAll(":", "-");
const evidenceDir = path.join(projectRoot, "test-results", "live-anonymous");
await mkdir(evidenceDir, { recursive: true });

const summary = {
  check: "BASE-LIVE-ANONYMOUS",
  generatedAt: createdAt,
  result: "FAIL",
};

async function expectNotAuthenticated(label, action) {
  let rejected = false;
  let rejection;
  try {
    await action();
  } catch (error) {
    rejected = true;
    rejection = error;
  }
  assert.ok(rejected, `${label} unexpectedly succeeded`);
  const message = rejection instanceof Error ? rejection.message : String(rejection);
  const errorData = rejection && typeof rejection === "object" && "data" in rejection
    ? rejection.data
    : undefined;
  assert.equal(
    errorData,
    "Not authenticated",
    `${label} rejected with unexpected Convex error data; wrapped message: ${message}`,
  );
  return errorData;
}

try {
  const rows = await client.query(api.listings.listPublic, {});
  assert.ok(Array.isArray(rows), "listPublic must return an array");
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), [...publicFields].sort(), "Public response fields drifted");
    assert.equal(row.status, "available", "Public response included an unavailable listing");
  }
  summary.publicRowCount = rows.length;
  summary.publicFieldWhitelist = publicFields;

  const currentUser = await client.query(api.users.current, {});
  assert.equal(currentUser, null, "Anonymous users.current must return null");
  summary.currentUser = currentUser;

  summary.listMineErrorData = await expectNotAuthenticated(
    "Anonymous listMine",
    () => client.query(api.listings.listMine, {}),
  );

  summary.createErrorData = await expectNotAuthenticated(
    "SECURITY FAILURE: anonymous create",
    () => client.mutation(api.listings.create, {
      name: `Anonymous probe ${runId}`,
      category: "DIY & repair",
      condition: "good",
      description: "Security probe: this listing must never be created.",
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
