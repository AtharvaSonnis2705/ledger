// Screenshot every page at phone / tablet / desktop widths in light and dark mode,
// and report console errors. Runs against the TEST server (port 4778, throwaway data).
// Usage: node scripts/shots.mjs <label> [page,page,...] [widths] [themes]
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = "http://127.0.0.1:4778";
const label = process.argv[2] ?? "latest";
const pages = (process.argv[3] ?? "/,/fds,/india,/us,/portfolio,/gold,/plan,/plan?tab=projection,/plan?tab=targets,/cash,/import,/settings").split(",");
const widths = (process.argv[4] ?? "390,768,1440").split(",").map(Number);
const themes = (process.argv[5] ?? "light,dark").split(",");
const pass = process.env.LEDGER_TEST_PASSPHRASE;
const out = path.join("docs/screens", label);
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const problems = [];
for (const theme of themes) {
  for (const w of widths) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w < 768 ? 844 : 900 }, colorScheme: theme, deviceScaleFactor: w < 768 ? 2 : 1 });
    const page = await ctx.newPage();
    page.on("console", (m) => m.type() === "error" && problems.push(`[${theme} ${w}] console: ${m.text().slice(0, 200)}`));
    page.on("pageerror", (e) => problems.push(`[${theme} ${w}] pageerror: ${e.message.slice(0, 200)}`));
    await page.goto(BASE + "/unlock");
    if (page.url().includes("/unlock")) {
      await page.fill("#passphrase", pass);
      await page.click("button[type=submit]");
      await page.waitForURL((u) => !u.pathname.startsWith("/unlock"), { timeout: 15000 });
    }
    for (const p of pages) {
      await page.goto(BASE + p, { waitUntil: "networkidle" });
      await page.waitForTimeout(700);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) problems.push(`[${theme} ${w}] ${p}: horizontal overflow ${overflow}px`);
      const name = `${p.replace(/[/?=]/g, "_").replace(/^_$/, "_home")}-${w}-${theme}.png`;
      await page.screenshot({ path: path.join(out, name), fullPage: true });
    }
    await ctx.close();
  }
}
await browser.close();
console.log(`Saved to ${out}`);
console.log(problems.length ? problems.join("\n") : "No console errors, no horizontal overflow.");
