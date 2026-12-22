import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

// Tests run in order against one fresh, offline ledger.
test.describe.configure({ mode: "serial" });

// Made up by playwright.config.ts for each run.
const PASS = process.env.E2E_PASSPHRASE!;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
});
test.afterAll(async () => {
  await page.close();
});

async function unlock() {
  await page.goto("/unlock");
  await page.fill("#passphrase", PASS);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/unlock"));
}

test("security: wrong Host header is refused (DNS rebinding guard)", async ({ request }) => {
  const r = await request.get("/unlock", { headers: { Host: "evil.example.com" } });
  expect(r.status()).toBe(403);
});

test("security: cross-site POST is refused", async ({ request }) => {
  const r = await request.post("/", { headers: { Origin: "https://evil.example.com" }, data: "x" });
  expect(r.status()).toBe(403);
});

test("security: pages need a session and send a strict CSP", async ({ request }) => {
  const r = await request.get("/fds", { maxRedirects: 0 });
  expect(r.status()).toBe(307);
  expect(r.headers()["location"]).toContain("/unlock");
  const u = await request.get("/unlock");
  expect(u.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(u.headers()["x-frame-options"]).toBe("DENY");
  const ping = await request.get("/api/ping");
  expect(ping.status()).toBe(401);
  const backup = await request.get("/api/backup");
  expect(backup.status()).toBe(401);
});

test("first run: set a passphrase and land on the empty state", async () => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/unlock/);
  await expect(page.getByRole("heading", { name: "Set a passphrase" })).toBeVisible();
  await page.fill("#passphrase", "short");
  await expect(page.getByRole("button", { name: /Create encrypted ledger/ })).toBeDisabled();
  await page.fill("#passphrase", PASS);
  await page.fill("#confirm", PASS + "x");
  await page.click("button[type=submit]");
  await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toContainText("don't match");
  await page.fill("#passphrase", PASS);
  await page.fill("#confirm", PASS);
  await page.click("button[type=submit]");
  await expect(page.getByRole("heading", { name: "Nothing tracked yet" })).toBeVisible();
});

test("add an FD: maturity preview and totals use the bank method", async () => {
  await page.goto("/fds?add=1");
  await page.waitForURL(/\/fds/);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Add an FD")).toBeVisible();
  // Owner is required
  await sheet.locator("#fd-bank").fill("Test Bank");
  await sheet.locator("#fd-principal").fill("100000");
  await sheet.locator("#fd-rate").fill("7");
  await sheet.locator("#fd-start").fill("2025-01-01");
  await sheet.locator("#fd-maturity").fill("2026-01-01");
  await expect(sheet.getByText("₹1,07,186")).toBeVisible(); // live preview
  await sheet.getByRole("button", { name: "Add FD", exact: true }).click();
  await expect(sheet.getByRole("alert")).toContainText("Choose whose this is");
  await sheet.getByText("Partner", { exact: true }).click();
  await sheet.getByRole("button", { name: "Add FD", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("FD added.")).toBeVisible();
  // It matured on 1 Jan 2026, so it sits in the Matured group with its maturity amount.
  await expect(page.getByRole("heading", { name: "Matured" })).toBeVisible();
  await expect(page.getByText("₹1,07,186").first()).toBeVisible();
});

test("FD: mark withdrawn, then undo from the toast", async () => {
  await page.getByRole("button", { name: /Actions for Test Bank FD/ }).first().click();
  await page.getByRole("menuitem", { name: "Mark withdrawn" }).click();
  await expect(page.getByText(/marked as withdrawn/)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Matured" })).toBeVisible();
});

test("owner filter: one person sees none of the other's FDs", async () => {
  await page.goto("/fds?owner=me");
  await expect(page.getByText("No FDs yet")).toBeVisible();
  await page.goto("/fds?owner=partner");
  await expect(page.locator("table").getByText("Test Bank").first()).toBeVisible();
});

test("add a stock by hand (offline: no price yet, value falls back to cost)", async () => {
  await page.goto("/india?add=1");
  const sheet = page.getByRole("dialog");
  await sheet.getByText("Me", { exact: true }).click();
  await sheet.locator("#tr-symbol").fill("RELIANCE");
  await sheet.locator("#tr-name").fill("Reliance Industries");
  await sheet.locator("#tr-qty").fill("10");
  await sheet.locator("#tr-price").fill("1200");
  await sheet.locator("#tr-date").fill("2024-03-01");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("RELIANCE added.")).toBeVisible();
  await expect(page.getByRole("cell", { name: /RELIANCE/ }).first()).toBeVisible();
  await expect(page.getByText("₹12,000").first()).toBeVisible();
});

test("selling more than you hold is refused", async () => {
  await page.getByRole("button", { name: /Actions for RELIANCE/ }).first().click();
  await page.getByRole("menuitem", { name: "Record a sale" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.locator("#tr-qty").fill("50");
  await sheet.locator("#tr-price").fill("1300");
  await sheet.getByRole("button", { name: "Record sale" }).click();
  await expect(sheet.getByRole("alert")).toContainText("only hold 10");
  await page.keyboard.press("Escape");
});

test("import: generic CSV preview, skip bad rows, then import", async () => {
  await page.goto("/import");
  await page.getByText("Ledger template").click();
  await page.setInputFiles("input[type=file]", path.join(__dirname, "../fixtures/generic-import.csv"));
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("3 to import")).toBeVisible();
  await expect(page.getByText("1 skipped")).toBeVisible();
  await page.getByRole("button", { name: /Import 3 rows/ }).click();
  await expect(page.getByText(/Imported 3 rows/)).toBeVisible();
  await page.goto("/us");
  await expect(page.getByRole("cell", { name: /VOO/ }).first()).toBeVisible();
});

test("import: INDmoney Excel report is recognised, sold rows left out, market price shown", async () => {
  await page.goto("/import");
  await page.getByText("Zerodha tradebook").click(); // deliberately the wrong type
  await page.setInputFiles("input[type=file]", path.join(__dirname, "../fixtures/indmoney-holdings.xlsx"));
  await expect(page.getByText("Recognised as INDmoney (US)")).toBeVisible();
  await page.locator("#main").getByText("Me", { exact: true }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("3 to import")).toBeVisible();
  await expect(page.getByText("2 fully sold, left out")).toBeVisible();
  await page.getByRole("button", { name: /Import 3 rows/ }).click();
  await expect(page.getByText(/Imported 3 rows/)).toBeVisible();
  await page.goto("/us?owner=me");
  // Offline: value comes from the report's own market price (12.345678901 × $180.50).
  await expect(page.locator("table").getByText("$2,228").first()).toBeVisible();
  await expect(page.locator("table").getByText("PFE")).toHaveCount(0);
});

test("import: bank demat statement (ISINs, no cost) is recognised, then a cost can be set", async () => {
  await page.goto("/import");
  await page.getByText("Zerodha tradebook").click(); // wrong type on purpose
  await page.setInputFiles("input[type=file]", path.join(__dirname, "../fixtures/demat-statement.csv"));
  await expect(page.getByText("Recognised as Bank demat statement")).toBeVisible();
  await page.locator("#main").getByText("Partner", { exact: true }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("4 to import")).toBeVisible();
  await expect(page.getByText(/have no purchase cost in this file/)).toBeVisible();
  await page.getByRole("button", { name: /Import 4 rows/ }).click();
  await expect(page.getByText(/Imported 4 rows/)).toBeVisible();

  await page.goto("/india?owner=partner");
  const table = page.locator("table");
  await expect(table.getByRole("button", { name: "Set cost" }).first()).toBeVisible();
  await expect(page.getByText(/without a cost count from import/)).toBeVisible();
  await table.getByRole("button", { name: "Set cost" }).first().click();
  const sheet = page.getByRole("dialog");
  await sheet.locator("#sc-cost").fill("600");
  await sheet.locator("#sc-date").fill("2023-04-10");
  await sheet.getByRole("button", { name: "Save cost" }).click();
  await expect(page.getByText(/Cost saved/)).toBeVisible();
  await expect(table.getByRole("button", { name: "Set cost" })).toHaveCount(2); // 3 without cost → 2 left (one had it)
});

test("overview shows net worth in ₹ and $, currency toggle and hide amounts work", async () => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Family net worth" })).toBeVisible();
  await expect(page.getByText(/≈ \$/).first()).toBeVisible();
  await page.getByRole("radiogroup", { name: "Display currency" }).getByRole("radio", { name: "Dollars" }).click();
  await expect(page.locator("main .amt").first()).toContainText("$");
  await page.getByRole("radiogroup", { name: "Display currency" }).getByRole("radio", { name: "Rupees" }).click();
  await page.keyboard.press("h");
  await expect(page.locator("html")).toHaveClass(/hide-amounts/);
  await page.keyboard.press("h");
  await expect(page.locator("html")).not.toHaveClass(/hide-amounts/);
});

test("goal calculator solves years", async () => {
  await page.goto("/plan");
  await expect(page.getByText(/yr|years|already there/).first()).toBeVisible();
  await page.getByRole("radio", { name: "Solve" }).nth(4).check(); // goal
  await expect(page.getByText(/you put in|grows to/)).toBeVisible();
});

test("wealth simulator: rates, withdrawals, one-offs and SIPs; saves and reloads; other tabs intact", async () => {
  await page.goto("/plan?tab=simulator", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Starting point" })).toBeVisible();
  // No withdrawals yet: pure growth.
  await expect(page.getByText(/No withdrawals set/)).toBeVisible();

  // A withdrawal far larger than the money: runs short.
  await page.locator("#sim-w").click();
  await page.locator("#sim-w").fill("50L");
  await expect(page.getByText(/Money runs short in \d{4}/)).toBeVisible();

  // Blank and zero everywhere still works (no NaN, no crash).
  await page.getByLabel("Inflation per year").fill("");
  await page.getByLabel("US stocks & ETFs return per year").fill("");
  await expect(page.locator("#main")).not.toContainText("NaN");

  // Back to something affordable, plus a one-off and a SIP.
  await page.locator("#sim-w").click();
  await page.locator("#sim-w").fill("10k");
  await page.getByLabel("Inflation per year").fill("6");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Expense name").fill("Course fee");
  await page.locator("[id^=sim-o-]").first().fill("1L");
  await page.getByRole("button", { name: "Add SIP" }).click();
  await page.locator("[id^=sim-s-]").first().fill("10k");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await expect(page.locator("#main")).not.toContainText("NaN");

  await page.getByRole("button", { name: "Save simulator" }).click();
  await expect(page.getByText("Simulator saved.")).toBeVisible();

  await page.goto("/plan?tab=simulator", { waitUntil: "networkidle" });
  await expect(page.locator("#sim-w")).toHaveValue("10,000");
  await expect(page.getByLabel("Expense name")).toHaveValue("Course fee");
  await expect(page.getByLabel("SIP name")).toHaveValue("SIP 1");

  // Existing tabs still work.
  await page.getByRole("tab", { name: "Projection" }).click();
  await expect(page.getByRole("heading", { name: "Assumptions" })).toBeVisible();
  await page.getByRole("tab", { name: "Goal calculator" }).click();
  await expect(page.getByText(/Fill in four/)).toBeVisible();
});

test("command palette jumps to a page", async () => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Jump to (⌘K)" }).waitFor();
  await page.keyboard.press("Meta+k");
  await page.getByRole("combobox").fill("gold");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/gold/);
});

test("lock, wrong passphrase, then unlock", async () => {
  await page.getByRole("button", { name: "Lock (L)" }).click();
  await expect(page).toHaveURL(/\/unlock/);
  await page.fill("#passphrase", "definitely-not-the-passphrase");
  await page.click("button[type=submit]");
  await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toContainText("didn't work");
  await unlock();
  await expect(page.getByRole("heading", { name: "Family net worth" })).toBeVisible();
});

test("encrypted backup downloads and is not readable SQLite", async () => {
  const resp = await page.request.get("/api/backup");
  expect(resp.status()).toBe(200);
  const body = JSON.parse((await resp.body()).toString("utf8"));
  expect(body.format).toBe("ledgerbackup");
  const db = Buffer.from(body.db, "base64");
  expect(db.subarray(0, 15).toString("utf8")).not.toBe("SQLite format 3");
});
