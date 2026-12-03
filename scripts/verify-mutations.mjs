import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const runId = `${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`;
const runRoot = path.join(projectRoot, "test-results", "mutations", runId);

const mutations = [
  {
    id: "public-owner-leak",
    file: "convex/listings.ts",
    from: "        _id: listing._id,",
    to: "        _id: listing._id,\n        ownerId: listing.ownerId,",
    testFile: "tests/contract/listings.test.ts",
    testName: "BASE-PUB-01/02",
    expectedFailure: "Public response fields drifted",
  },
  {
    id: "anonymous-create-auth-bypass",
    file: "convex/listings.ts",
    from: "    const userId = await ensureCurrentUser(ctx);",
    to: '    const userId = (await ctx.db.query("users").collect())[0]!._id;',
    testFile: "tests/contract/users.test.ts",
    testName: "BASE-ID-04 rejects anonymous protected listing functions",
    expectedFailure: "Anonymous listing creation unexpectedly succeeded",
  },
  {
    id: "owner-filter-removed",
    file: "convex/listings.ts",
    from: '.withIndex("by_owner", (q) => q.eq("ownerId", user._id))',
    to: '.withIndex("by_owner")',
    testFile: "tests/contract/listings.test.ts",
    testName: "BASE-MINE-01",
    expectedFailure: "Owner-scoped query leaked another owner's listing",
  },
  {
    id: "middleware-same-url-loop",
    file: "src/middleware.ts",
    from: "    if (rewriteUrl.href === request.nextUrl.href) {",
    to: "    if (rewriteUrl.href !== request.nextUrl.href) {",
    testFile: "tests/contract/middleware.test.ts",
    testName: "BASE-MW-01/02",
    expectedFailure: "Same-URL rewrite header was not removed",
  },
  {
    id: "admin-demotion-removed",
    file: "convex/lib/auth.ts",
    from: '  const role = adminIds.includes(identity.subject) ? "admin" : "user";',
    to: '  const role = adminIds.includes(identity.subject) ? "admin" : (existing?.role ?? "user");',
    testFile: "tests/contract/users.test.ts",
    testName: "BASE-ID-05",
    expectedFailure: "Admin role was not demoted after allowlist removal",
  },
  {
    id: "epoch-deletion-exposed",
    file: "convex/listings.ts",
    from: "      .filter((listing) => listing.deletedAt === undefined)",
    to: "      .filter((listing) => !listing.deletedAt)",
    testFile: "tests/contract/listings.test.ts",
    testName: "BASE-PUB-04",
    expectedFailure: "Epoch-zero soft-deleted listing became public",
  },
  {
    id: "loan-self-request-allowed",
    file: "convex/loans.ts",
    from: "    if (listing.ownerId === user._id) {",
    to: "    if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-AUTH-03",
    expectedFailure: "Self-request was accepted without the ownership guard",
  },
  {
    id: "loan-non-lender-approval",
    file: "convex/loans.ts",
    from: '    if (loan.lenderId !== user._id) {\n      throw new ConvexError("Only the listing owner can approve this loan");',
    to: '    if (loan.lenderId === user._id) {\n      throw new ConvexError("Only the listing owner can approve this loan");',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-AUTH-03",
    expectedFailure: "borrower approve was accepted",
  },
  {
    id: "loan-double-allocation",
    file: "convex/loans.ts",
    from: '    if (!listing || listing.deletedAt !== undefined || listing.status !== "available") {\n      throw new ConvexError("Listing is no longer available for approval");',
    to: '    if (!listing || listing.deletedAt !== undefined) {\n      throw new ConvexError("Listing is no longer available for approval");',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-TXN-02",
    expectedFailure: "Second approval allocated an unavailable listing",
  },
  {
    id: "loan-past-start-accepted",
    file: "convex/lib/loanDates.ts",
    from: "  if (startDate < today) {",
    to: "  if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-03",
    expectedFailure: "Past start date was accepted",
  },
  {
    id: "loan-approval-event-removed",
    file: "convex/loans.ts",
    from: '    const approvalEventId = await loanEvent(ctx, loan._id, user._id, "approved", "requested");',
    to: '    const approvalEventId = "probe-omitted-approval-event"; // Mutation probe: approval event intentionally omitted.',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-TXN-01",
    expectedFailure: "Approval did not write exactly one audit event",
  },
  {
    id: "loan-deleted-listing-restored",
    file: "convex/loans.ts",
    from: "  if (!listing || listing.deletedAt !== undefined) return false;",
    to: "  if (!listing) return false;",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-TXN-05",
    expectedFailure: "Deleted listing became available after return",
  },
  {
    id: "loan-participant-fields-overexposed",
    file: "convex/loans.ts",
    from: "    _id: loan._id,\n    listingId: loan.listingId,",
    to: "    _id: loan._id,\n    borrowerId: loan.borrowerId,\n    listingId: loan.listingId,",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-REQ-02",
    expectedFailure: "Participant response fields drifted",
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
    id: "loan-borrower-mark-returned-allowed",
    file: "convex/loans.ts",
    from: '    if (loan.lenderId !== user._id) {\n      throw new ConvexError("Only the lender can mark this loan returned");',
    to: '    if (loan.lenderId === user._id) {\n      throw new ConvexError("Only the lender can mark this loan returned");',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-AUTH-05",
    expectedFailure: "borrower markReturned was accepted",
  },
  {
    id: "loan-borrower-confirm-returned-allowed",
    file: "convex/loans.ts",
    from: '    if (loan.lenderId !== user._id) {\n      throw new ConvexError("Only the lender can confirm this return");',
    to: '    if (loan.lenderId === user._id) {\n      throw new ConvexError("Only the lender can confirm this return");',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-AUTH-05",
    expectedFailure: "borrower confirmReturned was accepted",
  },
  {
    id: "loan-request-return-restores-availability",
    file: "convex/loans.ts",
    from: '    await ctx.db.patch(loan._id, { status: "returnRequested" });',
    to: '    await ctx.db.patch(loan._id, { status: "returnRequested" });\n    await restoreAvailabilityIfFree(ctx, loan.listingId);',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-TXN-08",
    expectedFailure: "requestReturn changed listing availability",
  },
  {
    id: "loan-duplicate-active-request-allowed",
    file: "convex/loans.ts",
    from: '    for (const status of ["requested", "approved", "returnRequested"] as const) {',
    to: "    for (const status of [] as const) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-REQ-04",
    expectedFailure: "Duplicate active request accepted after requested",
  },
  {
    id: "loan-conflicting-pending-not-auto-rejected",
    file: "convex/lib/loanDates.ts",
    from: '    && other.status === "requested"\n',
    to: '    && other.status === "approved"\n',
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-TXN-10",
    expectedFailure: "Conflicting pending request was not auto-rejected",
  },
  {
    id: "loan-handoff-treated-as-conflict",
    file: "convex/lib/loanDates.ts",
    from: "  return !handoff;",
    to: "  return true;",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-TXN-10",
    expectedFailure: "Handoff request was auto-rejected",
  },
  {
    id: "loan-conflict-preview-cross-listing",
    file: "convex/lib/loanDates.ts",
    from: "    && other.listingId === target.listingId\n",
    to: "",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-12",
    expectedFailure: "Cross-listing request counted as conflict",
  },
  {
    id: "automation-signature-check-removed",
    file: "convex/http.ts",
    from: "  if (!verification.ok) {",
    to: "  if (false) {",
    testFile: "tests/contract/automation.test.ts",
    testName: "AUTO-HTTP-01",
    expectedFailure: "Unsigned request must be rejected",
  },
  {
    id: "automation-receipt-idempotency-removed",
    file: "convex/automation.ts",
    from: "    if (existing !== null) {",
    to: "    if (false) {",
    testFile: "tests/contract/automation.test.ts",
    testName: "AUTO-RECEIPT-01",
    expectedFailure: "Repeated receipt must be a no-op",
  },
  {
    id: "loan-date-ceiling-removed",
    file: "convex/lib/loanDates.ts",
    from: "  if (startDate > addUtcDays(today, MAX_START_OFFSET_DAYS)) {",
    to: "  if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-13",
    expectedFailure: "Start beyond one year was accepted",
  },
  {
    id: "loan-date-span-removed",
    file: "convex/lib/loanDates.ts",
    from: "  if (spanDays > MAX_LOAN_SPAN_DAYS) {",
    to: "  if (false) {",
    testFile: "tests/contract/loans.test.ts",
    testName: "LOAN-DATE-14",
    expectedFailure: "91-day loan was accepted",
  },
  {
    id: "admin-soft-delete-non-admin-allowed",
    file: "convex/admin.ts",
    from: "    await requireAdmin(ctx);\n    const listing = await ctx.db.get(args.listingId);",
    to: "    const listing = await ctx.db.get(args.listingId);",
    testFile: "tests/contract/admin.test.ts",
    testName: "ADMIN-AUTH-02",
    expectedFailure: "Non-admin softDeleteListing unexpectedly succeeded",
  },
  {
    id: "admin-settings-write-non-admin-allowed",
    file: "convex/admin.ts",
    from: "    const admin = await requireAdmin(ctx);",
    to: '    const admin = (await ctx.db.query("users").collect())[0]!;',
    testFile: "tests/contract/admin.test.ts",
    testName: "ADMIN-AUTH-02",
    expectedFailure: "Non-admin setOverdueReminderMode unexpectedly succeeded",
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
  for (const entry of ["convex", "src", "tests"]) {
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
