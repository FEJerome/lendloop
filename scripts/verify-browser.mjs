import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const baseUrl = process.env.LENDLOOP_BASE_URL ?? "http://127.0.0.1:3000";
const cdpUrl = process.env.LENDLOOP_CDP_URL ?? "http://127.0.0.1:17359";
const runId = new Date().toISOString().replaceAll(":", "-");
const outputDir = path.join(projectRoot, "test-results", "browser", runId);
await mkdir(outputDir, { recursive: true });

const summary = {
  check: "BASE-BROWSER-SMOKE",
  generatedAt: new Date().toISOString(),
  baseUrl,
  result: "FAIL",
  assertions: [],
  screenshots: [],
  consoleErrors: [],
  cleanupErrors: [],
};

function monitor(page, name) {
  page.on("console", (message) => {
    if (message.type() === "error") summary.consoleErrors.push({ page: name, text: message.text() });
  });
  page.on("pageerror", (error) => summary.consoleErrors.push({ page: name, text: error.message }));
}

async function openReady(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const text = document.querySelector(".result-count")?.textContent ?? "";
    return text.startsWith("Showing");
  });
}

async function assertNoOverflow(page, name) {
  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    content: document.documentElement.scrollWidth,
  }));
  assert.ok(dimensions.content <= dimensions.viewport, `${name} has horizontal overflow: ${JSON.stringify(dimensions)}`);
  summary.assertions.push(`${name}: no horizontal overflow`);
}

async function capture(page, fileName, expectedViewport) {
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
  }));
  assert.equal(viewport.width, expectedViewport.width, `${fileName}: actual viewport width drifted`);
  assert.equal(viewport.height, expectedViewport.height, `${fileName}: actual viewport height drifted`);
  const screenshotPath = path.join(outputDir, fileName);
  await page.screenshot({ path: screenshotPath, fullPage: true, timeout: 60_000 });
  const png = await readFile(screenshotPath);
  assert.ok(png.length >= 24 && png.subarray(1, 4).toString("ascii") === "PNG", `${fileName}: invalid PNG evidence`);
  const image = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  summary.screenshots.push({ file: fileName, viewport, image });
}

let anonymousContext;
let signedIn;

try {
  const browser = await chromium.connectOverCDP(cdpUrl);
  anonymousContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const anonymous = await anonymousContext.newPage();
  monitor(anonymous, "anonymous");
  await openReady(anonymous);
  await anonymous.getByRole("button", { name: "Sign in to lend or borrow" }).waitFor();
  assert.equal(await anonymous.locator(".listing-manager").count(), 0, "Anonymous user saw the listing manager");
  assert.equal(await anonymous.getByRole("button", { name: "My workshop", exact: true }).count(), 0, "Anonymous user saw the workshop navigation item");
  summary.assertions.push("anonymous: sign-in CTA visible, workshop navigation and listing manager hidden");

  let emptyCategory = null;
  for (const category of ["Garden", "Kitchen", "Outdoor", "DIY & repair"]) {
    await anonymous.getByRole("button", { name: category, exact: true }).click();
    await anonymous.waitForLoadState("networkidle");
    await anonymous.waitForFunction(() => {
      const text = document.querySelector(".result-count")?.textContent ?? "";
      return text.startsWith("Showing");
    });
    const rows = anonymous.locator(".tool-row");
    const rowCount = await rows.count();
    if (rowCount === 0) {
      await anonymous.getByRole("heading", { name: "No tools here yet." }).waitFor();
      assert.equal(await anonymous.getByRole("button", { name: category, exact: true }).getAttribute("aria-pressed"), "true");
      emptyCategory = category;
      break;
    }
    const renderedCategories = await rows.locator(".tool-facts span:first-child").allTextContents();
    assert.ok(renderedCategories.every((value) => value === category), `${category} filter leaked another category`);
  }
  if (emptyCategory) {
    summary.assertions.push(`anonymous: category filter and empty state work (${emptyCategory})`);
  } else {
    summary.assertions.push("anonymous: every category filter returned only its own rows; empty-state assertion not applicable because every category has public tools");
  }

  await anonymous.getByRole("button", { name: "All tools", exact: true }).click();
  await anonymous.locator(".tool-row").first().waitFor();
  await capture(anonymous, "anonymous-desktop-1440.png", { width: 1440, height: 900 });
  await assertNoOverflow(anonymous, "anonymous desktop");

  await anonymous.setViewportSize({ width: 390, height: 844 });
  await capture(anonymous, "anonymous-mobile-390.png", { width: 390, height: 844 });
  await assertNoOverflow(anonymous, "anonymous mobile");

  const signedInContext = browser.contexts()[0];
  assert.ok(signedInContext, "No persistent CDP context found");
  signedIn = await signedInContext.newPage();
  await signedIn.setViewportSize({ width: 1440, height: 900 });
  monitor(signedIn, "signed-in");
  await openReady(signedIn);
  await signedIn.getByRole("button", { name: /^My workshop/ }).click();
  await signedIn.locator(".listing-manager").waitFor();
  await signedIn.getByRole("button", { name: "Publish listing", exact: true }).waitFor({ state: "visible" });
  await signedIn.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((item) => item.textContent === "Publish listing");
    return button && !button.disabled;
  });
  const expectedListing = process.env.LENDLOOP_EXPECT_LISTING_NAME ?? "Test Cordless Drill";
  const forbiddenListing = process.env.LENDLOOP_FORBIDDEN_LISTING_NAME;
  const createListing = process.env.LENDLOOP_CREATE_LISTING_NAME;

  if (createListing) {
    await signedIn.getByLabel("Tool name").fill(createListing);
    await signedIn.getByLabel("Short description").fill("Synthetic second-user fixture for the verification baseline.");
    await signedIn.getByRole("button", { name: "Publish listing", exact: true }).click();
    await signedIn.locator(".form-success").waitFor();
    summary.assertions.push("signed-in: real listing creation succeeded through the form");
  }

  if (expectedListing === "NONE") {
    await signedIn.getByText("Nothing listed yet. Your first published tool will appear here.").waitFor();
  } else {
    await signedIn.locator(".my-listings-list li").filter({ hasText: expectedListing }).first().waitFor();
  }
  if (forbiddenListing) {
    assert.equal(
      await signedIn.locator(".my-listings-list li").filter({ hasText: forbiddenListing }).count(),
      0,
      `Owner-scoped view leaked another user's listing: ${forbiddenListing}`,
    );
    summary.assertions.push("signed-in: another user's listing is absent from My listings");
  }
  summary.assertions.push("signed-in: profile initialized, publish enabled, owner-scoped listing view verified");

  await capture(signedIn, "signed-in-desktop-1440.png", { width: 1440, height: 900 });
  await assertNoOverflow(signedIn, "signed-in desktop");
  await signedIn.setViewportSize({ width: 390, height: 844 });
  await capture(signedIn, "signed-in-mobile-390.png", { width: 390, height: 844 });
  await assertNoOverflow(signedIn, "signed-in mobile");

  assert.deepEqual(summary.consoleErrors, [], "Browser console/page errors were reported");
  summary.result = "PASS";
} catch (error) {
  summary.error = error instanceof Error ? error.message : String(error);
} finally {
  if (signedIn && !signedIn.isClosed()) {
    try {
      await signedIn.close();
    } catch (error) {
      summary.cleanupErrors.push(`signed-in page: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (anonymousContext) {
    try {
      await anonymousContext.close();
    } catch (error) {
      summary.cleanupErrors.push(`anonymous context: ${error instanceof Error ? error.message : String(error)}`);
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

// The created pages and incognito context are closed above. Exiting drops this
// process's CDP socket without closing the persistent, signed-in Chrome.
process.exit(summary.result === "PASS" ? 0 : 1);
