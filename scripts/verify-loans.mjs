import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const baseUrl = process.env.LENDLOOP_BASE_URL ?? "http://127.0.0.1:3000";
// Default fixture is the synthetic Drill; never default to the user's manual Hammer records.
const listingName = process.env.LENDLOOP_LOAN_LISTING_NAME ?? "Test Cordless Drill";
const crossListingName = process.env.LENDLOOP_CROSS_LISTING_NAME ?? "Ab";
const runId = new Date().toISOString().replaceAll(":", "-");
const outputDir = path.join(projectRoot, "test-results", "loans", runId);
await mkdir(outputDir, { recursive: true });

const summary = {
  check: "LOAN-LIVE-AB-UX",
  generatedAt: new Date().toISOString(),
  baseUrl,
  listingName,
  result: "FAIL",
  assertions: [],
  screenshots: [],
  consoleErrors: [],
  cleanupErrors: [],
};

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

function utcAfterDays(days) {
  const parsed = new Date();
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function monitor(page, name) {
  page.on("console", (message) => {
    if (message.type() === "error") summary.consoleErrors.push({ page: name, text: message.text() });
  });
  page.on("pageerror", (error) => summary.consoleErrors.push({ page: name, text: error.message }));
}

async function openReady(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (document.querySelector(".result-count")?.textContent ?? "").startsWith("Showing"));
}

async function openWorkshop(page) {
  if ((await page.locator(".loan-workspace").count()) === 0) {
    await page.getByRole("button", { name: /^My workshop/ }).click();
  }
  await page.locator(".loan-workspace").waitFor();
}

async function openSignedIn(page) {
  await openReady(page);
  await openWorkshop(page);
}

async function openBrowse(page) {
  await page.getByRole("button", { name: "Browse tools", exact: true }).click();
  await page.waitForFunction(() => (document.querySelector(".result-count")?.textContent ?? "").startsWith("Showing"));
}

async function capture(page, fileName, expectedViewport) {
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
  }));
  assert.equal(viewport.width, expectedViewport.width);
  assert.equal(viewport.height, expectedViewport.height);
  const screenshotPath = path.join(outputDir, fileName);
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true, timeout: 60_000 });
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  const png = await readFile(screenshotPath);
  const image = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  summary.screenshots.push({ file: fileName, viewport, image });
}

async function clickTab(page, name) {
  await page.getByRole("tab", { name, exact: true }).click();
}

// Match the fixture by its exact heading, not a substring: short names like "Ab"
// otherwise match counterparties, descriptions, or other rows. The `has` locator
// must be page-rooted: Playwright re-scopes it per row, while a selector rooted
// at the group container can never match inside a single row.
function fixtureRows(scope, name = listingName) {
  return scope.locator(".loan-row").filter({ has: scope.page().getByRole("heading", { name, exact: true }) });
}

function newestActive(page, name = listingName) {
  return fixtureRows(page.locator(".loan-group-active"), name).first();
}

async function assertActiveStatus(page, status, name = listingName) {
  await newestActive(page, name).locator(".loan-status").filter({ hasText: status }).waitFor();
}

async function openHistory(page) {
  const toggle = page.locator(".history-toggle").first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.locator(".history-panel").waitFor();
}

async function newestHistory(page, name = listingName) {
  await openHistory(page);
  const panel = page.locator(".history-panel");
  // History orders by request creation time, so a fixture requested early but
  // decided late (e.g. the Ab cleanup rejection) can sit beyond page one.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const row = fixtureRows(panel, name).first();
    if ((await row.count()) > 0) return row;
    const more = panel.locator(".load-more");
    if ((await more.count()) === 0) break;
    const before = await panel.locator(".loan-row").count();
    await more.click();
    await page.waitForFunction(
      (count) => document.querySelectorAll(".history-panel .loan-row").length > count,
      before,
      { timeout: 10_000 },
    );
  }
  return fixtureRows(panel, name).first();
}

async function assertHistoryStatus(page, status, name = listingName) {
  await (await newestHistory(page, name)).locator(".loan-status").filter({ hasText: status }).waitFor();
}

async function pendingCount(page) {
  const summary = page.locator(".pending-summary[data-pending-count]");
  if ((await summary.count()) === 0) return 0;
  return Number(await summary.getAttribute("data-pending-count"));
}

async function waitForPendingCount(page, expected) {
  await page.waitForFunction((count) => {
    const node = document.querySelector(".pending-summary[data-pending-count]");
    return node !== null && Number(node.getAttribute("data-pending-count")) === count;
  }, expected, { timeout: 15_000 });
}

function shelfRow(page, name = listingName) {
  return page.locator(".tool-row").filter({ has: page.getByRole("heading", { name, exact: true }) }).first();
}

async function openRequestDialog(page, name = listingName) {
  const row = shelfRow(page, name);
  await row.getByRole("button", { name: "Request this tool", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  return dialog;
}

const tabPanelIds = { "My requests": "borrowing", "Incoming requests": "incoming" };

async function expandActiveRows(panel) {
  // Active paginates five rows at a time; rows beyond page one are invisible to
  // any reset/assertion unless every Load more page is expanded first.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const more = panel.locator(".loan-group-active .load-more");
    if ((await more.count()) === 0) return;
    const before = await panel.locator(".loan-group-active .loan-row").count();
    await more.click();
    await panel.page().waitForFunction(
      ({ rootId, count }) => {
        const root = document.getElementById(rootId);
        if (!root) return false;
        return root.querySelectorAll(".loan-group-active .loan-row").length > count
          || root.querySelector(".loan-group-active .load-more") === null;
      },
      { rootId: await panel.getAttribute("id"), count: before },
      { timeout: 10_000 },
    );
  }
  throw new Error("Active pagination did not terminate after 40 pages");
}

// A failed previous run can leave an active loan on a fixture, which blocks new requests.
// Reset only that fixture's active rows; other listings and terminal history are untouched.
async function resetFixtureLoans(page, tabName, name = listingName) {
  await openWorkshop(page);
  await clickTab(page, tabName);
  // Anchor every read on the target tab's own panel: a shared `.loan-group` wait
  // can otherwise resolve against the previous tab's DOM before React swaps it.
  const panel = page.locator(`#panel-${tabPanelIds[tabName]}`);
  await panel.locator(".loan-group, .loan-empty").first().waitFor({ timeout: 15_000 });
  let reset = false;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await expandActiveRows(panel);
    const row = fixtureRows(panel.locator(".loan-group-active"), name).first();
    if ((await row.count()) === 0) {
      assert.equal(
        await fixtureRows(panel.locator(".loan-group-active"), name).count(),
        0,
        `Fixture ${name} still has active loans after reset on ${tabName}`,
      );
      return reset;
    }
    const cancelRequest = row.getByRole("button", { name: "Cancel request", exact: true });
    const cancelLoan = row.getByRole("button", { name: "Cancel loan", exact: true });
    const reject = row.getByRole("button", { name: "Reject", exact: true });
    if ((await cancelRequest.count()) > 0) await cancelRequest.click();
    else if ((await cancelLoan.count()) > 0) await cancelLoan.click();
    else if ((await reject.count()) > 0) await reject.click();
    else throw new Error(`Cannot reset active fixture loan on ${tabName}`);
    reset = true;
    await page.waitForFunction(({ fixture }) => ![...document.querySelectorAll(".loan-group-active .loan-row")]
      .some((item) => item.querySelector("h3")?.textContent === fixture), { fixture: name }, { timeout: 15_000 });
  }
  throw new Error(`Too many active fixture loans on ${tabName}`);
}

async function submitValidRequest(page, startDate, endDate, name = listingName) {
  await openBrowse(page);
  const dialog = await openRequestDialog(page, name);
  await dialog.getByLabel("Start date (UTC)").fill(startDate);
  await dialog.getByLabel("End date (UTC)").fill(endDate);
  await dialog.getByRole("button", { name: "Send loan request", exact: true }).click();
  await dialog.getByText("Request sent.", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "View My requests", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.locator(".loan-workspace").waitFor();
  await assertActiveStatus(page, "Requested", name);
}

async function assertPublicPresence(anonymous, expected) {
  await openReady(anonymous);
  await anonymous.waitForFunction(({ name, shouldExist }) => {
    const rows = [...document.querySelectorAll(".tool-row")];
    return rows.some((row) => row.textContent?.includes(name)) === shouldExist;
  }, { name: listingName, shouldExist: expected });
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, `${label} has horizontal overflow`);
}

const pages = [];
let anonymousContext;

try {
  const [browserA, browserB] = await Promise.all([
    chromium.connectOverCDP("http://127.0.0.1:17359"),
    chromium.connectOverCDP("http://127.0.0.1:17360"),
  ]);
  const contextA = browserA.contexts()[0];
  const contextB = browserB.contexts()[0];
  assert.ok(contextA && contextB, "Both persistent user contexts are required");

  const a = await contextA.newPage();
  const b = await contextB.newPage();
  pages.push(a, b);
  monitor(a, "A");
  monitor(b, "B");
  await a.setViewportSize({ width: 1440, height: 900 });
  await b.setViewportSize({ width: 1440, height: 900 });
  await Promise.all([openSignedIn(a), openSignedIn(b)]);
  summary.fixtureReset = false;
  for (const fixture of [listingName, crossListingName]) {
    summary.fixtureReset = (await resetFixtureLoans(b, "My requests", fixture)) || summary.fixtureReset;
    summary.fixtureReset = (await resetFixtureLoans(a, "Incoming requests", fixture)) || summary.fixtureReset;
  }

  anonymousContext = await browserA.newContext({ viewport: { width: 1440, height: 900 } });
  const anonymous = await anonymousContext.newPage();
  pages.push(anonymous);
  monitor(anonymous, "anonymous");
  await assertPublicPresence(anonymous, true);
  assert.equal(await anonymous.locator(".listing-manager").count(), 0);
  assert.equal(await anonymous.getByRole("button", { name: "My workshop", exact: true }).count(), 0);
  assert.equal(await anonymous.locator(".primary-nav .nav-item").count(), 1);
  summary.assertions.push("anonymous: target listing is available, workshop navigation and request area are absent");

  await assertNoOverflow(anonymous, "anonymous desktop shelf");
  await anonymous.setViewportSize({ width: 390, height: 844 });
  await assertNoOverflow(anonymous, "anonymous narrow shelf");
  await anonymous.setViewportSize({ width: 1440, height: 900 });
  summary.assertions.push("responsive: anonymous shelf has no horizontal overflow at 1440px or 390px (long unbroken descriptions must wrap)");

  // Create a real cross-listing pending request so the approval preview is tested against
  // an actual same-window conflict on another tool, not an empty queue.
  await submitValidRequest(b, utcToday(), utcToday(), crossListingName);
  await openWorkshop(a);
  await clickTab(a, "Incoming requests");
  await assertActiveStatus(a, "Requested", crossListingName);
  summary.assertions.push("cross-listing setup: B has a real pending request on Ab before the Drill request");

  await a.waitForFunction(() => document.querySelector(".loan-group, .loan-empty") !== null, undefined, { timeout: 15_000 });
  const initialPending = await pendingCount(a);
  summary.initialPendingCount = initialPending;
  if (initialPending === 0) {
    assert.equal(await a.locator(".pending-summary").count(), 0, "Zero pending requests must not render a summary");
    assert.equal(await a.locator(".tab-badge").count(), 0, "Zero pending requests must not render a badge");
    summary.assertions.push("pending signal: hidden while A has no pending incoming requests");
  }

  await clickTab(b, "My requests");
  const initialActive = await b.locator(".loan-group-active .loan-row").count();
  await openBrowse(b);
  const dateDialog = await openRequestDialog(b);
  const today = utcToday();
  assert.equal(await dateDialog.getByLabel("Start date (UTC)").getAttribute("min"), today);
  await dateDialog.getByLabel("Start date (UTC)").fill("2000-01-01");
  await dateDialog.getByLabel("End date (UTC)").fill("2000-01-01");
  await dateDialog.getByRole("button", { name: "Send loan request", exact: true }).click();
  await dateDialog.getByText(`Start date cannot be before today (${today} UTC).`, { exact: true }).waitFor();
  assert.equal(await dateDialog.getByText("Request sent.", { exact: true }).count(), 0);
  await capture(b, "01-invalid-past-date.png", { width: 1440, height: 900 });
  summary.assertions.push("date: past start shows product-owned inline error without success");

  await dateDialog.getByLabel("Start date (UTC)").fill(utcAfterDays(40));
  await dateDialog.getByLabel("End date (UTC)").fill(utcAfterDays(40));
  await dateDialog.getByLabel("Start date (UTC)").fill(utcAfterDays(41));
  assert.equal(await dateDialog.getByLabel("End date (UTC)").inputValue(), utcAfterDays(40));
  assert.equal(await dateDialog.getByLabel("End date (UTC)").getAttribute("min"), utcAfterDays(41));
  await dateDialog.getByText("End date must be on or after the start date.", { exact: true }).waitFor();
  assert.equal(await dateDialog.getByText("Request sent.", { exact: true }).count(), 0);
  summary.assertions.push("date: advancing start immediately preserves end, updates min, and shows inline range error without a write");

  await dateDialog.getByLabel("Start date (UTC)").fill(utcAfterDays(41));
  assert.equal(await dateDialog.getByLabel("End date (UTC)").getAttribute("min"), utcAfterDays(41));
  await dateDialog.getByLabel("End date (UTC)").fill(utcAfterDays(40));
  await dateDialog.getByRole("button", { name: "Send loan request", exact: true }).click();
  await dateDialog.getByText("End date must be on or after the start date.", { exact: true }).waitFor();
  summary.assertions.push("date: end minimum follows start and reversed range is rejected inline");

  await dateDialog.getByLabel("Start date (UTC)").fill(utcAfterDays(800));
  await dateDialog.getByLabel("End date (UTC)").fill(utcAfterDays(801));
  await dateDialog.getByRole("button", { name: "Send loan request", exact: true }).click();
  await dateDialog.getByText("Start date cannot be more than one year from today.", { exact: true }).waitFor();
  assert.equal(await dateDialog.getByText("Request sent.", { exact: true }).count(), 0);
  summary.assertions.push("date: start beyond one year is rejected inline without a write");

  await dateDialog.getByLabel("Start date (UTC)").fill(utcToday());
  await dateDialog.getByLabel("End date (UTC)").fill(utcAfterDays(120));
  await dateDialog.getByRole("button", { name: "Send loan request", exact: true }).click();
  await dateDialog.getByText("Loan period cannot exceed 90 days.", { exact: true }).waitFor();
  assert.equal(await dateDialog.getByText("Request sent.", { exact: true }).count(), 0);
  summary.assertions.push("date: a span over 90 days is rejected inline without a write");

  await dateDialog.getByLabel("Start date (UTC)").fill(today);
  await dateDialog.getByLabel("End date (UTC)").fill(today);
  await dateDialog.getByRole("button", { name: "Send loan request", exact: true }).click();
  await dateDialog.getByText("Request sent.", { exact: true }).waitFor();
  await dateDialog.getByRole("button", { name: "View My requests", exact: true }).click();
  await b.getByRole("dialog").waitFor({ state: "detached" });
  await b.locator(".loan-workspace").waitFor();
  await assertActiveStatus(b, "Requested");
  assert.equal(await b.locator(".loan-group-active .loan-row").count(), initialActive + 1);
  await capture(b, "02-b-requested.png", { width: 1440, height: 900 });
  summary.assertions.push("request: same-day valid request appears once in My requests Active");

  await openBrowse(b);
  const requestedToolRow = shelfRow(b);
  await requestedToolRow.getByText("Requested", { exact: true }).waitFor();
  assert.equal(
    await requestedToolRow.getByRole("button", { name: "Request this tool", exact: true }).count(),
    0,
    "A borrower with an active loan was offered another request action for the same tool",
  );
  summary.assertions.push("duplicate prevention: B sees Requested state instead of another request action for the same tool");
  await openWorkshop(b);
  await clickTab(b, "My requests");

  await waitForPendingCount(a, initialPending + 1);
  if (initialPending === 0) {
    await a.locator(".workshop-tabs .tab-badge").waitFor();
    assert.equal(await a.locator(".workshop-tabs .tab-badge").getAttribute("data-pending-count"), "1");
    summary.assertions.push("pending signal: badge and summary appear for A without a page reload after B submits");
  } else {
    await a.locator(".workshop-tabs .tab-badge").waitFor();
    summary.assertions.push(`pending signal: badge and summary count rose from ${initialPending} to ${initialPending + 1} for A without a reload`);
  }
  await assertActiveStatus(a, "Requested");
  await capture(a, "03-a-pending-signal.png", { width: 1440, height: 900 });

  await openBrowse(a);
  await a.locator(".pending-summary-global[data-pending-count]").waitFor();
  assert.equal(
    await a.locator(".pending-summary-global").getAttribute("data-pending-count"),
    String(initialPending + 1),
    "Global Browse-tools pending banner did not reflect the new request",
  );
  await a.locator(".primary-nav .tab-badge").waitFor();
  assert.equal(
    await a.locator(".primary-nav .tab-badge").getAttribute("data-pending-count"),
    String(initialPending + 1),
    "Workshop nav badge count must match the global banner",
  );
  summary.assertions.push("pending signal: global banner and workshop nav badge appear on Browse tools without a reload");
  await a.locator(".pending-summary-global .link-action").click();
  await a.locator(".loan-workspace").waitFor();
  assert.equal(
    await a.getByRole("tab", { name: /Incoming requests/ }).getAttribute("aria-selected"),
    "true",
    "Review now must select the Incoming requests tab",
  );
  await assertActiveStatus(a, "Requested");
  summary.assertions.push("pending signal: global Review now opens Incoming requests");

  const previewHints = await newestActive(a).locator(".loan-hint").allTextContents();
  assert.ok(
    !previewHints.some((text) => text.includes("auto-reject")),
    "Cross-listing pending request leaked into the approval conflict preview",
  );
  const crossPreviewHints = await newestActive(a, crossListingName).locator(".loan-hint").allTextContents();
  assert.ok(
    !crossPreviewHints.some((text) => text.includes("auto-reject")),
    "The other tool's pending request was counted as its own conflict",
  );
  summary.assertions.push("approval preview: a real same-window request on another listing is not counted on either card");

  await newestActive(a).getByRole("button", { name: "Approve", exact: true }).click();
  await assertActiveStatus(a, "Approved");
  await assertActiveStatus(b, "Approved");
  await assertActiveStatus(a, "Requested", crossListingName);
  await assertPublicPresence(anonymous, false);
  await capture(a, "04-a-approved.png", { width: 1440, height: 900 });
  summary.assertions.push("approval: A approves B and public availability is removed");

  await newestActive(b).getByRole("button", { name: "Request return", exact: true }).click();
  await assertActiveStatus(b, "Return pending");
  await b.getByText("Awaiting lender confirmation", { exact: true }).waitFor();
  await b.getByText("Return requested. The lender can now confirm receipt.", { exact: true }).waitFor();
  await assertActiveStatus(a, "Return pending");
  // F4: returns awaiting confirmation count toward A's actionable badge.
  await waitForPendingCount(a, initialPending + 1);
  summary.assertions.push("pending signal: return-pending is counted in A's actionable badge");
  await assertPublicPresence(anonymous, false);
  await capture(b, "05-b-return-pending.png", { width: 1440, height: 900 });
  await capture(a, "06-a-confirm-return.png", { width: 1440, height: 900 });
  summary.assertions.push("two-step return: B requests return, status becomes Return pending, listing stays unavailable");

  await newestActive(a).getByRole("button", { name: "Confirm return", exact: true }).click();
  await a.getByText("Return confirmed. This tool is available on the public shelf again.", { exact: true }).waitFor();
  await assertHistoryStatus(a, "Returned");
  await assertHistoryStatus(b, "Returned");
  await assertPublicPresence(anonymous, true);
  await capture(b, "07-b-return-history.png", { width: 1440, height: 900 });
  summary.assertions.push("two-step return: A confirms receipt, status becomes Returned, and public availability is restored");

  await submitValidRequest(b, utcAfterDays(7), utcAfterDays(8));
  await assertActiveStatus(a, "Requested");
  await newestActive(a).getByRole("button", { name: "Approve", exact: true }).click();
  await assertActiveStatus(a, "Approved");
  await assertPublicPresence(anonymous, false);
  await newestActive(a).getByRole("button", { name: "Mark returned", exact: true }).click();
  await a.getByText("Return confirmed. This tool is available on the public shelf again.", { exact: true }).waitFor();
  await assertHistoryStatus(a, "Returned");
  await assertHistoryStatus(b, "Returned");
  await assertPublicPresence(anonymous, true);
  summary.assertions.push("one-step return: A marks returned directly from Approved and restores availability");

  await submitValidRequest(b, utcAfterDays(9), utcAfterDays(10));
  await assertActiveStatus(a, "Requested");
  await newestActive(a).getByRole("button", { name: "Reject", exact: true }).click();
  await assertHistoryStatus(a, "Rejected");
  await assertHistoryStatus(b, "Rejected");
  await assertPublicPresence(anonymous, true);
  summary.assertions.push("rejection: A rejects a pending request without changing availability");

  await submitValidRequest(b, utcAfterDays(11), utcAfterDays(12));
  await newestActive(b).getByRole("button", { name: "Cancel request", exact: true }).click();
  await b.getByText("Request cancelled. Listing availability was unchanged.", { exact: true }).waitFor();
  await assertHistoryStatus(b, "Cancelled");
  await assertHistoryStatus(a, "Cancelled");
  await assertPublicPresence(anonymous, true);
  summary.assertions.push("pending cancellation: B cancels without changing availability");

  await submitValidRequest(b, utcAfterDays(13), utcAfterDays(14));
  await assertActiveStatus(a, "Requested");
  await newestActive(a).getByRole("button", { name: "Approve", exact: true }).click();
  await assertActiveStatus(a, "Approved");
  await assertPublicPresence(anonymous, false);
  await newestActive(a).getByRole("button", { name: "Cancel loan", exact: true }).click();
  await a.getByText("Loan cancelled. This tool is available on the public shelf again.", { exact: true }).waitFor();
  await assertHistoryStatus(a, "Cancelled");
  await assertHistoryStatus(b, "Cancelled");
  await assertPublicPresence(anonymous, true);
  summary.assertions.push("approved cancellation: either-party path restores availability");

  await submitValidRequest(b, utcAfterDays(15), utcAfterDays(16));
  await assertActiveStatus(a, "Requested");
  await newestActive(a).getByRole("button", { name: "Reject", exact: true }).click();
  await assertHistoryStatus(a, "Rejected");
  summary.assertions.push("history volume: an additional terminal record was created for pagination coverage");

  await openBrowse(b);
  await openWorkshop(b);
  await clickTab(b, "My requests");
  await b.locator(".loan-group-active").waitFor();
  const activeStatuses = await b.locator(".loan-group-active .loan-status").allTextContents();
  for (const status of activeStatuses) {
    assert.ok(["Requested", "Approved", "Return pending"].includes(status), `Terminal status leaked into Active: ${status}`);
  }
  assert.equal(await b.locator(".history-panel").count(), 0, "History must be collapsed by default");
  const historyToggle = b.locator(".history-toggle").first();
  await historyToggle.waitFor();
  assert.equal(await historyToggle.getAttribute("aria-expanded"), "false");
  const historyTotal = Number((await historyToggle.textContent()).match(/History \((\d+)\)/)?.[1]);
  assert.ok(historyTotal > 5, `Expected more than five terminal requests for pagination evidence, saw ${historyTotal}`);
  await historyToggle.click();
  await b.locator(".history-panel").waitFor();
  assert.equal(await b.locator(".history-panel .loan-row").count(), 5, "History first page must hold five rows");
  const historyCountText = await b.locator(".history-panel .loan-group-count").textContent();
  assert.match(historyCountText, /^Showing 5 of \d+$/);
  const historyStatuses = await b.locator(".history-panel .loan-status").allTextContents();
  for (const status of historyStatuses) {
    assert.ok(["Rejected", "Cancelled", "Returned"].includes(status), `Active status leaked into History: ${status}`);
  }
  await b.locator(".history-panel").getByRole("button", { name: "Load more", exact: true }).click();
  assert.equal(await b.locator(".history-panel .loan-row").count(), Math.min(10, historyTotal));
  await capture(b, "08-b-history-pagination.png", { width: 1440, height: 900 });
  summary.assertions.push(`list governance: Active excludes terminal states; History collapsed by default and pages 5 at a time (total ${historyTotal})`);

  const navBox = await b.locator(".primary-nav").boundingBox();
  const mainBox = await b.locator(".app-main").boundingBox();
  assert.ok(navBox && mainBox && navBox.x + navBox.width <= mainBox.x + 1, "Wide layout must place navigation left of the content");
  assert.equal(await b.getByRole("button", { name: /^My workshop/ }).getAttribute("aria-current"), "page");
  await capture(b, "09-b-workshop-desktop.png", { width: 1440, height: 900 });
  summary.assertions.push("navigation: 1440px sidebar sits left of the workshop and marks My workshop as current");

  await b.setViewportSize({ width: 390, height: 844 });
  const mobileNavBox = await b.locator(".primary-nav").boundingBox();
  const mobileMainBox = await b.locator(".app-main").boundingBox();
  assert.ok(mobileNavBox && mobileMainBox && mobileNavBox.y + mobileNavBox.height <= mobileMainBox.y + 1, "Narrow layout must place navigation above the content");
  await assertNoOverflow(b, "workshop mobile");
  await capture(b, "10-b-workshop-mobile.png", { width: 390, height: 844 });
  await b.getByRole("button", { name: "Browse tools", exact: true }).click();
  await b.waitForFunction(() => (document.querySelector(".result-count")?.textContent ?? "").startsWith("Showing"));
  await assertNoOverflow(b, "browse mobile");
  await capture(b, "11-b-browse-mobile.png", { width: 390, height: 844 });
  summary.assertions.push("navigation: 390px uses top tabs above content and neither view overflows horizontally");

  await b.setViewportSize({ width: 1440, height: 900 });
  await openWorkshop(a);
  await clickTab(a, "Incoming requests");
  await newestActive(a, crossListingName).getByRole("button", { name: "Reject", exact: true }).click();
  await assertHistoryStatus(a, "Rejected", crossListingName);
  await openWorkshop(b);
  await clickTab(b, "My requests");
  await assertHistoryStatus(b, "Rejected", crossListingName);
  summary.assertions.push("cross-listing cleanup: the Ab request is rejected without changing the Drill outcome");

  await openBrowse(b);
  const escapeDialog = await openRequestDialog(b);
  // Fill a submittable form first: Escape must discard it, never submit it.
  await escapeDialog.getByLabel("Start date (UTC)").fill(utcToday());
  await escapeDialog.getByLabel("End date (UTC)").fill(utcToday());
  await b.keyboard.press("Escape");
  await b.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await b.getByText("Request sent.", { exact: true }).count(), 0, "Escape must not submit the request");
  await openWorkshop(b);
  await clickTab(b, "My requests");
  await b.locator("#panel-borrowing .loan-group, #panel-borrowing .loan-empty").first().waitFor({ timeout: 15_000 });
  assert.equal(
    await fixtureRows(b.locator("#panel-borrowing .loan-group-active")).count(),
    0,
    "Escape discarded the dialog but a Drill loan appeared in My requests Active",
  );
  summary.assertions.push("dialog: Escape closes a filled request dialog without creating a request");

  assert.deepEqual(summary.consoleErrors, [], "Browser console/page errors were reported");
  summary.result = "PASS";
} catch (error) {
  summary.error = error instanceof Error ? error.message : String(error);
} finally {
  for (const page of pages) {
    if (!page.isClosed()) {
      try {
        await page.close();
      } catch (error) {
        summary.cleanupErrors.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
  if (anonymousContext) {
    try {
      await anonymousContext.close();
    } catch (error) {
      summary.cleanupErrors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (summary.cleanupErrors.length > 0) {
    summary.result = "FAIL";
    summary.error ??= `Cleanup failed: ${summary.cleanupErrors.join("; ")}`;
  }
  const resultPath = path.join(outputDir, "result.json");
  await writeFile(resultPath, `${JSON.stringify(summary, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  console.log(JSON.stringify({ ...summary, evidence: path.relative(projectRoot, resultPath) }, null, 2));
}

process.exit(summary.result === "PASS" ? 0 : 1);
