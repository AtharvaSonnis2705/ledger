import { expect, test, type Browser, type Page } from "@playwright/test";

// The public demo: many visitors on one server. The important question is isolation.
test.describe.configure({ mode: "serial" });

const PASS = process.env.E2E_PASSPHRASE!;

async function visitor(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  return ctx.newPage();
}

async function oneClick(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("heading", { name: "Family net worth" })).toBeVisible();
}

async function addFd(page: Page, bank: string) {
  await page.goto("/fds?add=1");
  const sheet = page.getByRole("dialog");
  await sheet.getByText("Partner", { exact: true }).click();
  await sheet.locator("#fd-bank").fill(bank);
  await sheet.locator("#fd-principal").fill("123000");
  await sheet.locator("#fd-rate").fill("7");
  await sheet.locator("#fd-start").fill("2026-01-01");
  await sheet.locator("#fd-maturity").fill("2029-01-01");
  await sheet.getByRole("button", { name: "Add FD", exact: true }).click();
  await expect(page.locator("table").getByText(bank).first()).toBeVisible();
}

let a: Page;
let b: Page;

test("one click opens a ledger full of sample data, with a warning and a countdown", async ({ browser }) => {
  a = await visitor(browser);
  await oneClick(a);
  await expect(a.getByText("Demo with made-up numbers.")).toBeVisible();
  await expect(a.getByText(/Deleted in \d+ min/)).toBeVisible();
});

test("two visitors never see each other's data, even at the same moment", async ({ browser }) => {
  b = await visitor(browser);
  await oneClick(b);
  await Promise.all([addFd(a, "Alpha Bank"), addFd(b, "Beta Bank")]);
  // Hammer both sessions in parallel and check every single response.
  const hits = await Promise.all(
    Array.from({ length: 40 }, async (_, i) => {
      const [page, own, other] = i % 2 ? [a, "Alpha Bank", "Beta Bank"] : [b, "Beta Bank", "Alpha Bank"];
      const html = await (await page.request.get("/fds")).text();
      return html.includes(own) && !html.includes(other);
    }),
  );
  expect(hits.every(Boolean)).toBe(true);
  const ics = await (await a.request.get("/api/ics")).text();
  expect(ics).toContain("Alpha Bank");
  expect(ics).not.toContain("Beta Bank");
});

test("deleting everything in one ledger leaves the other alone", async () => {
  await b.goto("/settings");
  await b.getByLabel("Type DELETE EVERYTHING to confirm").fill("DELETE EVERYTHING");
  await b.getByRole("button", { name: "Delete everything" }).click();
  await expect(b.getByText("All data deleted.")).toBeVisible();
  await a.goto("/fds");
  await expect(a.locator("table").getByText("Alpha Bank").first()).toBeVisible();
});

test("a stranger, or a made-up cookie, gets nothing", async ({ playwright, baseURL }) => {
  for (const cookie of ["", "ledger_session=guess", `ledger_session=${"A".repeat(43)}; ledger_visitor=../../etc`]) {
    const r = await playwright.request.newContext({ baseURL, extraHTTPHeaders: cookie ? { Cookie: cookie } : {} });
    expect((await r.get("/fds", { maxRedirects: 0 })).status()).toBe(307);
    expect((await r.get("/api/backup")).status()).toBe(401);
    expect((await r.get("/api/ics")).status()).toBe(401);
    await r.dispose();
  }
});

test("locking a one-click demo destroys it", async () => {
  const old = (await a.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  await a.getByRole("button", { name: "Lock (L)" }).click();
  await expect(a.getByRole("button", { name: "Try the demo" })).toBeVisible();
  const replay = await a.request.get("/fds", { headers: { Cookie: old }, maxRedirects: 0 });
  expect(replay.status()).toBe(307);
});

test("own passphrase: encrypted, locks, refuses a wrong one, reopens with the right one", async ({ browser }) => {
  const p = await visitor(browser);
  await p.goto("/");
  await p.getByRole("button", { name: "Set your own passphrase" }).click();
  await p.fill("#passphrase", PASS);
  await p.fill("#confirm", PASS);
  await p.getByRole("button", { name: "Create encrypted ledger" }).click();
  await expect(p.getByRole("heading", { name: "Family net worth" })).toBeVisible();

  const backup = JSON.parse(await (await p.request.get("/api/backup")).text());
  expect(Buffer.from(backup.db, "base64").subarray(0, 15).toString("latin1")).not.toBe("SQLite format 3");

  await p.getByRole("button", { name: "Lock (L)" }).click();
  await expect(p.getByRole("heading", { name: "Unlock" })).toBeVisible();
  await p.fill("#passphrase", "not-the-passphrase");
  await p.getByRole("button", { name: "Unlock" }).click();
  await expect(p.getByText("That passphrase didn't work.")).toBeVisible();
  await p.fill("#passphrase", PASS);
  await p.getByRole("button", { name: "Unlock" }).click();
  await expect(p.getByRole("heading", { name: "Family net worth" })).toBeVisible();

  // Names: editable, used everywhere, and not an HTML injection point.
  await p.goto("/settings");
  await p.locator("#s-n1").fill("Kavya");
  await p.locator("#s-n2").fill("<b>Rohan");
  await p.getByRole("button", { name: "Save names" }).click();
  await expect(p.getByText("Names saved.")).toBeVisible();
  await p.goto("/?owner=me");
  await expect(p.getByRole("heading", { name: "Kavya's net worth" })).toBeVisible();
  await expect(p.getByRole("radio", { name: "bRohan" })).toBeVisible();

  // Prices are frozen: no outside requests from the demo.
  await p.getByTitle(/Fetch end-of-day prices/).click();
  await expect(p.getByText(/frozen sample prices/).first()).toBeVisible();
});

test("public-server guards: wrong host, cross-site post, restore upload, headers", async ({ playwright, baseURL }) => {
  const r = await playwright.request.newContext({ baseURL });
  expect((await r.get("/unlock", { headers: { Host: "evil.example.com" } })).status()).toBe(403);
  expect((await r.get("/unlock", { headers: { Host: "127.0.0.1:4777" } })).status()).toBe(403);
  expect((await r.post("/unlock", { headers: { Origin: "https://evil.example.com" }, data: "x" })).status()).toBe(403);
  expect((await r.post("/api/backup", { headers: { Origin: baseURL! }, data: "x" })).status()).toBe(403);
  const health = await r.get("/api/health", { headers: { Host: "healthcheck.railway.app" } });
  expect(await health.text()).toBe("ok");
  const h = (await r.get("/unlock")).headers();
  expect(h["content-security-policy"]).not.toContain("unsafe-eval");
  expect(h["strict-transport-security"]).toContain("max-age");
  await r.dispose();
});

test("one connection can't create ledgers without limit", async ({ browser }) => {
  // The server for this run allows 8 per hour, and three are used above.
  for (let i = 0; i < 5; i++) {
    const p = await visitor(browser);
    await oneClick(p);
    await p.context().close();
  }
  const p = await visitor(browser);
  await p.goto("/");
  await p.getByRole("button", { name: "Try the demo" }).click();
  await expect(p.getByText(/Try again in an hour/)).toBeVisible();
});
