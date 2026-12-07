/**
 * Playwright walkthrough for the LendLoop blog demo.
 *
 * Covers, against the built dist/ served over a local static server:
 *   - full borrow/return closed loop in EN and ZH (request -> approve ->
 *     request return -> confirm returned -> shelf available again)
 *   - owner one-step "Mark returned" path
 *   - Reset
 *   - role switching
 *   - language priority: ?lang= > localStorage > navigator
 *   - 390px mobile: no horizontal overflow, dialog usable
 *   - zero console/page errors
 *
 * Run from anywhere: node demo/scripts/walkthrough.mjs
 * Playwright resolves from the main repo's node_modules.
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEMO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(DEMO_ROOT, "dist");
const OUT = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(DEMO_ROOT, "..", "test-results", "demo-implementation");
const PORT = 4899; // outside the screen-ctrl guard range (17321-17340)

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };

function serve() {
  const server = createServer(async (req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    const file = path.join(DIST, rel);
    if (!file.startsWith(DIST)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
}

async function fullLoop(page, lang, labels) {
  // labels: { request, send, approve, requestReturn, confirmReturned, noticeSent, noticeApproved, noticeReturnRequested, noticeReturned, available }
  const drill = page.locator('[data-tool="drill"]');
  await drill.getByRole("button", { name: labels.request }).click();
  await page.getByRole("dialog").getByRole("button", { name: labels.send }).click();
  await page.getByTestId("notice").waitFor();
  check(`${lang}: request sent notice`, (await page.getByTestId("notice").innerText()).includes(labels.noticeSent));
  await shot(page, `${lang}-01-request-sent`);

  await page.getByTestId("role-owner").click();
  await page.getByRole("button", { name: labels.approve }).click();
  check(`${lang}: approved notice`, (await page.getByTestId("notice").innerText()).includes(labels.noticeApproved));
  await shot(page, `${lang}-02-owner-approved`);

  await page.getByTestId("role-borrower").click();
  await page.getByRole("button", { name: labels.requestReturn }).click();
  check(
    `${lang}: return requested notice`,
    (await page.getByTestId("notice").innerText()).includes(labels.noticeReturnRequested),
  );

  await page.getByTestId("role-owner").click();
  await page.getByRole("button", { name: labels.confirmReturned }).click();
  check(`${lang}: returned notice`, (await page.getByTestId("notice").innerText()).includes(labels.noticeReturned));
  await shot(page, `${lang}-03-returned`);

  await page.getByTestId("role-borrower").click();
  await drill.getByText(labels.available, { exact: true }).waitFor();
  check(`${lang}: drill available again after return`, true);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const server = await serve();
  // The main repo's playwright 1.65 expects a chromium build that is not
  // downloaded on this machine; use the installed system Chrome instead.
  const browser = await chromium.launch({ channel: "chrome" });
  const consoleErrors = [];

  function watch(page, tag) {
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`${tag}: ${msg.text()}`);
    });
    page.on("pageerror", (err) => consoleErrors.push(`${tag}: pageerror ${err.message}`));
  }

  try {
    // ---- EN full loop, desktop ----
    const enCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
    const en = await enCtx.newPage();
    watch(en, "en");
    await en.goto(`http://127.0.0.1:${PORT}/?lang=en`);
    check("en: html lang", (await en.getAttribute("html", "lang")) === "en");
    check(
      "en: bilingual authenticity banner",
      (await en.locator(".demo-banner").innerText()).includes("Interactive demo with preset data"),
    );
    await fullLoop(en, "en", {
      request: "Request this tool",
      send: "Send request",
      approve: "Approve",
      requestReturn: "Request return",
      confirmReturned: "Confirm returned",
      noticeSent: "Request sent",
      noticeApproved: "Loan approved",
      noticeReturnRequested: "Return requested",
      noticeReturned: "Returned",
      available: "Available",
    });

    // Reset: shelf fully available, request lists back to empty states.
    await en.getByTestId("reset").click();
    await en.getByText("No active requests yet.", { exact: false }).waitFor();
    const availableCount = await en.locator(".availability", { hasText: "Available" }).count();
    check("en: reset restores 3 available tools", availableCount === 3, `count=${availableCount}`);
    await shot(en, "en-04-after-reset");
    await enCtx.close();

    // ---- ZH full loop + owner one-step mark returned, desktop ----
    const zhCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "zh-CN" });
    const zh = await zhCtx.newPage();
    watch(zh, "zh");
    await zh.goto(`http://127.0.0.1:${PORT}/?lang=zh`);
    check("zh: html lang", (await zh.getAttribute("html", "lang")) === "zh-CN");
    check("zh: banner keeps bilingual text", (await zh.locator(".demo-banner").innerText()).includes("预设数据交互演示"));
    await fullLoop(zh, "zh", {
      request: "申请借用",
      send: "提交申请",
      approve: "批准",
      requestReturn: "申请归还",
      confirmReturned: "确认归还",
      noticeSent: "申请已发出",
      noticeApproved: "已批准",
      noticeReturnRequested: "已申请归还",
      noticeReturned: "已归还",
      available: "可借",
    });

    // Owner direct mark-returned path on the ladder.
    await zh.locator('[data-tool="ladder"]').getByRole("button", { name: "申请借用" }).click();
    await zh.getByRole("dialog").getByRole("button", { name: "提交申请" }).click();
    await zh.getByTestId("role-owner").click();
    await zh.getByRole("button", { name: "批准" }).click();
    await zh.getByRole("button", { name: "标记已归还" }).click();
    check("zh: mark-returned notice", (await zh.getByTestId("notice").innerText()).includes("已归还"));
    await zh.getByTestId("role-borrower").click();
    await zh.locator('[data-tool="ladder"]').getByText("可借", { exact: true }).waitFor();
    check("zh: ladder available after mark returned", true);
    await shot(zh, "zh-04-mark-returned");

    // In-page language toggle (zh -> en) persists to localStorage.
    await zh.getByTestId("lang-toggle").click();
    await zh.locator(".demo-header").getByText("LendLoop").waitFor();
    check("zh: toggle to en", (await zh.getAttribute("html", "lang")) === "en");
    const stored = await zh.evaluate(() => localStorage.getItem("lendloop-demo-lang"));
    check("lang: toggle persists to localStorage", stored === "en", `stored=${stored}`);
    await zhCtx.close();

    // ---- Language priority: localStorage beats navigator, ?lang= beats both ----
    const pCtx = await browser.newContext({ locale: "zh-CN" });
    const p = await pCtx.newPage();
    watch(p, "prio");
    await p.goto(`http://127.0.0.1:${PORT}/`);
    check("lang: navigator zh picked without param/storage", (await p.getAttribute("html", "lang")) === "zh-CN");
    await p.evaluate(() => localStorage.setItem("lendloop-demo-lang", "en"));
    await p.goto(`http://127.0.0.1:${PORT}/`);
    check("lang: localStorage beats navigator", (await p.getAttribute("html", "lang")) === "en");
    await p.goto(`http://127.0.0.1:${PORT}/?lang=zh`);
    check("lang: ?lang= beats localStorage", (await p.getAttribute("html", "lang")) === "zh-CN");
    await pCtx.close();

    // ---- Mobile 390px: no horizontal overflow, dialog usable ----
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", isMobile: true });
    const m = await mCtx.newPage();
    watch(m, "mobile");
    await m.goto(`http://127.0.0.1:${PORT}/?lang=en`);
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("mobile: no horizontal overflow at 390px", overflow <= 0, `overflow=${overflow}px`);
    await shot(m, "mobile-01-shelf");
    await m.locator('[data-tool="mower"]').getByRole("button", { name: "Request this tool" }).click();
    await m.getByRole("dialog").waitFor();
    const dialogFits = await m.evaluate(() => {
      const dlg = document.querySelector(".request-dialog").getBoundingClientRect();
      return dlg.left >= 0 && dlg.right <= window.innerWidth;
    });
    check("mobile: request dialog fits viewport", dialogFits);
    await shot(m, "mobile-02-dialog");
    await m.getByRole("dialog").getByRole("button", { name: "Send request" }).click();
    check("mobile: request sent", (await m.getByTestId("notice").innerText()).includes("Request sent"));
    const overflowAfter = await m.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check("mobile: no overflow after interaction", overflowAfter <= 0, `overflow=${overflowAfter}px`);
    await shot(m, "mobile-03-requested");
    await mCtx.close();

    // ---- Footer source link is a placeholder, not a real repo URL ----
    const linkCtx = await browser.newContext();
    const lp = await linkCtx.newPage();
    await lp.goto(`http://127.0.0.1:${PORT}/?lang=en`);
    const href = await lp.locator(".demo-footer a").getAttribute("href");
    check("footer: source link points to the public repository", href === "https://github.com/FEJerome/lendloop", `href=${href}`);
    await linkCtx.close();
  } finally {
    await browser.close();
    server.close();
  }

  check("zero console/page errors across all contexts", consoleErrors.length === 0, consoleErrors.join(" | "));

  const { writeFile } = await import("node:fs/promises");
  await writeFile(path.join(OUT, "walkthrough-results.json"), JSON.stringify({ results, consoleErrors }, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed. Evidence: ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
