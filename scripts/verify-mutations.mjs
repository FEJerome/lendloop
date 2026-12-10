import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const runId = `${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`;
const runRoot = path.join(projectRoot, "test-results", "mutations", runId);

// Mutation-red probes for the Supabase/Next.js slice. Each opens one hole in
// the frontend/server-entry source and proves the deterministic suite catches
// it. Database-layer probes (RLS, RPC checks, grants) live in the database
// slice (tests/db-mutation, probes P1-P5).
const mutations = [
  {
    id: "public-owner-leak",
    file: "src/lib/queries.ts",
    from: ".select(PUBLIC_LISTING_COLUMNS)",
    to: '.select("*")',
    testFile: "tests/contract/listings.test.ts",
    testName: "BASE-PUB-01/02",
    expectedFailure: "six granted columns",
  },
  {
    id: "postgrest-error-message-swallowed",
    file: "src/lib/queries.ts",
    from: "throw new Error(error.message || `Unexpected database error in ${context}`);",
    to: "throw new Error(`Unexpected database error in ${context}`);",
    testFile: "tests/contract/listings.test.ts",
    testName: "BASE-PUB-05",
    expectedFailure: "permission denied for table listings",
  },
  {
    id: "loan-past-start-accepted",
    file: "src/lib/loan-dates.ts",
    from: "  if (startDate < today) {",
    to: "  if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-09",
    expectedFailure: "Start date cannot be before today",
  },
  {
    id: "loan-date-ceiling-removed",
    file: "src/lib/loan-dates.ts",
    from: "  if (startDate > addUtcDays(today, MAX_START_OFFSET_DAYS)) {",
    to: "  if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-13/14",
    expectedFailure: "Start date cannot be more than one year from today.",
  },
  {
    id: "loan-date-span-removed",
    file: "src/lib/loan-dates.ts",
    from: "  if (spanDays > MAX_LOAN_SPAN_DAYS) {",
    to: "  if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-13/14",
    expectedFailure: "Loan period cannot exceed 90 days.",
  },
  {
    id: "loan-handoff-treated-as-conflict",
    file: "src/lib/loan-dates.ts",
    from: "  return !handoff;",
    to: "  return true;",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-11",
    expectedFailure: "expected true to be false",
  },
  {
    id: "loan-conflict-preview-cross-listing",
    file: "src/lib/loan-dates.ts",
    from: "    && other.listingId === target.listingId\n",
    to: "",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-12",
    expectedFailure: "Cross-listing request counted as conflict",
  },
  {
    id: "loan-conflict-pending-only-removed",
    file: "src/lib/loan-dates.ts",
    from: '    && other.status === "requested"\n',
    to: '    && other.status === "approved"\n',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-12",
    expectedFailure: '"l3"',
  },
  {
    id: "loan-unavailable-return-announced-public",
    file: "src/lib/loan-feedback.ts",
    from: "    : `${result} The listing was not returned to the public shelf.`;",
    to: "    : `${result} This tool is available on the public shelf again.`;",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-UI-01",
    expectedFailure: "Unavailable listing was falsely announced as public",
  },
  {
    id: "loan-notification-recipient-drift",
    file: "src/lib/loanViews.ts",
    from: 'recipientDisplayName: asString(record.recipient_display_name, "loan notification", "recipient_display_name"),',
    to: 'recipientDisplayName: asString(record.listing_name, "loan notification", "recipient_display_name"),',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-RPC-01",
    expectedFailure: "Bob Example",
  },
  {
    id: "loan-auto-rejections-dropped",
    file: "src/lib/loanViews.ts",
    from: "    for (const rejection of record.auto_rejections) {",
    to: "    for (const rejection of []) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-RPC-02",
    expectedFailure: '"event-3"',
  },
  {
    id: "loan-availability-null-coerced",
    file: "src/lib/loanViews.ts",
    from: "    result.availabilityRestored = record.availability_restored;",
    to: "    result.availabilityRestored = Boolean(record.availability_restored);",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-RPC-03",
    expectedFailure: "Pending-request cancel must surface null",
  },
  {
    id: "server-auth-error-status-flattened",
    file: "src/lib/server/loanMutations.ts",
    from: '    const status = error.code === "42501" ? 401 : 400;',
    to: "    const status = 400;",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-SRV-04",
    expectedFailure: "expected 400 to be 401",
  },
  {
    id: "notification-dispatch-skipped",
    file: "src/lib/server/loanMutations.ts",
    from: "  for (const notification of result.notifications) {",
    to: "  for (const notification of []) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-SRV-01",
    expectedFailure: "toHaveBeenCalledTimes",
  },
  {
    id: "polling-fallback-removed",
    file: "src/lib/remoteData.ts",
    from: "      timer = setInterval(() => void load(), pollIntervalMs);",
    to: "      timer = null;",
    testFile: "tests/contract/remoteData.test.ts",
    testName: "LIVE-02",
    expectedFailure: "Polling fallback must refetch inside the 15 s badge window",
  },
  {
    id: "visibility-refetch-removed",
    file: "src/lib/remoteData.ts",
    from: '    if (visibility && visibility.visibilityState === "visible") void load();',
    to: "    if (false) void load();",
    testFile: "tests/contract/remoteData.test.ts",
    testName: "LIVE-03",
    expectedFailure: "visibilitychange back to visible must trigger a refetch",
  },
  {
    id: "middleware-session-refresh-removed",
    file: "src/lib/supabase/middleware.ts",
    from: "  await supabase.auth.getUser();",
    to: "  // Mutation probe: session refresh intentionally omitted.",
    testFile: "tests/contract/middleware.test.ts",
    testName: "BASE-MW-01",
    expectedFailure: "Middleware must touch auth so the session is refreshed",
  },
  {
    id: "route-error-passthrough-removed",
    file: "src/app/api/loans/request/route.ts",
    from: "      return json(error.status, { error: error.message });",
    to: '      return json(error.status, { error: "loan-request-failed" });',
    testFile: "tests/contract/loanRoutes.test.ts",
    testName: "LOAN-API-03",
    expectedFailure: "Not authenticated",
  },
];

async function runVitest(variantRoot, mutation) {
  const outputPath = path.join(runRoot, `${mutation.id}.txt`);
  const args = [
    path.join(projectRoot, "node_modules", "vitest", "vitest.mjs"),
    "run",
    "--root",
    variantRoot,
    "--config",
    path.join(variantRoot, "vitest.config.mts"),
    mutation.testFile,
    "-t",
    mutation.testName,
  ];
  const command = [process.execPath, ...args].join(" ");

  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: projectRoot,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("close", async (code) => {
      const report = [
        `Mutation: ${mutation.id}`,
        `Command: ${command}`,
        `Expected failure signature: ${mutation.expectedFailure}`,
        `Exit code: ${code}`,
        "",
        output,
      ].join("\n");
      await writeFile(outputPath, report, { encoding: "utf8", flag: "wx" });
      resolve({ code, output, outputPath });
    });
  });
}

await mkdir(path.dirname(runRoot), { recursive: true });
await mkdir(runRoot, { recursive: false });
let failed = false;
const summary = {
  check: "MUTATION-RED",
  generatedAt: new Date().toISOString(),
  runId,
  result: "FAIL",
  mutations: [],
};

for (const mutation of mutations) {
  const variantRoot = path.join(runRoot, mutation.id);
  await mkdir(variantRoot, { recursive: false });
  for (const entry of ["src", "tests"]) {
    await cp(path.join(projectRoot, entry), path.join(variantRoot, entry), { recursive: true });
  }
  for (const entry of ["package.json", "tsconfig.json", "vitest.config.mts"]) {
    await cp(path.join(projectRoot, entry), path.join(variantRoot, entry));
  }

  const target = path.join(variantRoot, mutation.file);
  const source = await readFile(target, "utf8");
  const occurrences = source.split(mutation.from).length - 1;
  if (occurrences !== 1) {
    throw new Error(`${mutation.id}: expected exactly one mutation anchor, found ${occurrences}`);
  }
  await writeFile(target, source.replace(mutation.from, mutation.to), "utf8");

  const result = await runVitest(variantRoot, mutation);
  let outcome = "RED CONFIRMED";
  if (result.code === 0) {
    outcome = "FALSE GREEN";
    failed = true;
    console.error(`[FALSE GREEN] ${mutation.id}: injected defect was not detected`);
  } else if (result.output.includes("No tests found")) {
    outcome = "INVALID RED";
    failed = true;
    console.error(`[INVALID RED] ${mutation.id}: targeted test was not found`);
  } else if (!result.output.includes(mutation.expectedFailure)) {
    outcome = "INVALID RED";
    failed = true;
    console.error(`[INVALID RED] ${mutation.id}: missing expected failure signature: ${mutation.expectedFailure}`);
  } else {
    console.log(`[RED CONFIRMED] ${mutation.id}: ${path.relative(projectRoot, result.outputPath)}`);
  }
  summary.mutations.push({
    id: mutation.id,
    target: mutation.file,
    testFile: mutation.testFile,
    testName: mutation.testName,
    expectedFailure: mutation.expectedFailure,
    outcome,
    log: path.relative(projectRoot, result.outputPath),
  });
}

summary.result = failed ? "FAIL" : "PASS";
const summaryPath = path.join(runRoot, "result.json");
await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
console.log(`Mutation result: ${path.relative(projectRoot, summaryPath)}`);

console.log(`Mutation evidence: ${path.relative(projectRoot, runRoot)}`);
if (failed) process.exitCode = 1;
