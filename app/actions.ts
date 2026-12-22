"use server";
// Every action that touches data runs inside withSession(), which verifies the session and
// selects that visitor's ledger. Without it, getDb() throws.
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { allowNewLedger, browserLedger, clearSessionCookie, readSessionCookie, setSessionCookie, setVisitorCookie, withSession } from "@/lib/auth";
import { changePassphrase, createVisitorLedger, currentLedger, destroyLedger, endSession, getDb, isInitialized, setIdleMinutes, setupPassphrase, unlock, withLedger } from "@/lib/db";
import { removeDemo, seedDemo } from "@/lib/demo";
import { DEMO, DEMO_LIMITS, OFFLINE } from "@/lib/mode";
import { cleanName, DEFAULT_NAMES } from "@/lib/people";
import { todayIST } from "@/lib/finance/dates";
import { parseImport, type ImportKind, type ImportRow } from "@/lib/import/parse";
import { resolveIsins } from "@/lib/import/resolve";
import { checkFdAlerts } from "@/lib/jobs";
import { buildModel, loadNames, loadPlan, writeSnapshot } from "@/lib/model";
import { parseSimConfig, SIM_SETTING_KEY } from "@/lib/simulator-config";
import { lookupName, refreshPrices } from "@/lib/prices/refresh";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function str(fd: FormData, k: string, max = 120): string {
  return String(fd.get(k) ?? "").trim().slice(0, max);
}
function numField(fd: FormData, k: string): number {
  const v = String(fd.get(k) ?? "").replace(/[₹$,\s]/g, "");
  return v === "" ? NaN : Number(v);
}
function owner(fd: FormData): "me" | "partner" {
  const o = str(fd, "owner");
  if (o !== "me" && o !== "partner") throw new Error("Choose whose this is.");
  return o;
}
function done(message?: string): ActionResult {
  revalidatePath("/", "layout");
  return { ok: true, message };
}
/** withSession for actions that report errors as a result instead of throwing. */
async function guarded<T extends ActionResult>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await withSession(fn);
  } catch (e) {
    return fail(e) as { ok: false; error: string };
  }
}
function fail(e: unknown): ActionResult {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg === "LOCKED") return { ok: false, error: "Ledger locked itself. Unlock and try again." };
  if (/database or disk is full/i.test(msg)) return { ok: false, error: "This demo ledger is full." };
  return { ok: false, error: msg };
}

// ---------- Lock / unlock ----------

type UnlockState = { error?: string; retryInMs?: number };

async function openedSession(token: string): Promise<never> {
  await setSessionCookie(token);
  redirect("/");
}

export async function unlockAction(_: unknown, fd: FormData): Promise<UnlockState> {
  const pass = String(fd.get("passphrase") ?? "");
  const existing = await browserLedger();
  if (existing && isInitialized(existing)) {
    const r = await unlock(existing, pass);
    if (!r.ok) return { error: r.error, retryInMs: r.retryInMs };
    return openedSession(r.token);
  }

  // First run: set a passphrase.
  if (pass !== String(fd.get("confirm") ?? "")) return { error: "The two passphrases don't match." };
  if (!DEMO) {
    const r = await setupPassphrase(existing!, pass);
    if (!r.ok) return { error: r.error };
    return openedSession(r.token);
  }
  if (pass.length < 12) return { error: "Use at least 12 characters." };
  return createDemoLedger(pass, false);
}

/** Public demo: one click opens a sample ledger, encrypted with a random passphrase nobody sees. */
export async function startDemoAction(): Promise<UnlockState> {
  if (!DEMO) return { error: "Not available." };
  return createDemoLedger(randomBytes(24).toString("base64url"), true);
}

async function createDemoLedger(passphrase: string, oneClick: boolean): Promise<UnlockState> {
  if (!(await allowNewLedger())) return { error: "That's a lot of demos from one connection. Try again in an hour." };
  const made = createVisitorLedger(oneClick);
  if (!made) return { error: "The demo is full right now. Try again in a few minutes." };
  const r = await setupPassphrase(made.ledger, passphrase);
  if (!r.ok) {
    destroyLedger(made.ledger);
    return { error: r.error };
  }
  withLedger(made.ledger, seedDemo);
  endSession(await readSessionCookie()); // leave any earlier demo
  await setVisitorCookie(made.visitorToken);
  return openedSession(r.token);
}

/** Public demo: delete this browser's ledger and go back to the start. */
export async function startOverAction() {
  if (DEMO) {
    const l = await browserLedger();
    if (l) destroyLedger(l);
    await clearSessionCookie();
  }
  redirect("/unlock");
}

export async function lockAction() {
  endSession(await readSessionCookie());
  await clearSessionCookie();
  redirect("/unlock");
}

// ---------- Display preferences (cookies, no data) ----------

export async function setPrefAction(key: "ccy" | "hide" | "density", value: string) {
  const allowed: Record<string, string[]> = { ccy: ["INR", "USD"], hide: ["0", "1"], density: ["comfortable", "compact"] };
  if (!allowed[key]?.includes(value)) return;
  (await cookies()).set(`ledger_${key}`, value, { httpOnly: false, sameSite: "strict", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

// ---------- Prices ----------

export async function refreshAction(): Promise<ActionResult & { updated?: number; failed?: string[] }> {
  return guarded(async () => {
    try {
      if (DEMO) return { ok: true, updated: 0, failed: [], message: "The demo uses frozen sample prices, so there's nothing to fetch." };
      const r = await refreshPrices();
      writeSnapshot();
      checkFdAlerts();
      revalidatePath("/", "layout");
      if (r.errors.length && r.updated === 0) return { ok: false, error: `Couldn't reach the price sources. ${r.errors[0]}` };
      return { ok: true, updated: r.updated, failed: r.failed, message: r.failed.length ? `Updated ${r.updated}. No price for ${r.failed.join(", ")}.` : `Updated ${r.updated} prices.` };
    } catch (e) {
      return fail(e);
    }
  });
}

export async function lookupTickerAction(symbol: string, exchange: string): Promise<{ name: string; price: number | null } | null> {
  return withSession(async () => {
    if (OFFLINE) return null;
    if (!/^[A-Za-z0-9.&^=_-]{1,20}$/.test(symbol) || !["NSE", "BSE", "US", "AMFI"].includes(exchange)) return null;
    try {
      return await lookupName(symbol.toUpperCase(), exchange);
    } catch {
      return null;
    }
  });
}

// ---------- FDs ----------

export async function saveFdAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const id = Number(fd.get("id") || 0);
      const o = owner(fd);
      const bank = str(fd, "bank", 60);
      const label = str(fd, "label", 60);
      const principal = numField(fd, "principal");
      const rate = numField(fd, "rate");
      const start = str(fd, "start", 10);
      const maturity = str(fd, "maturity", 10);
      const notes = str(fd, "notes", 300);
      if (!bank) throw new Error("Add the bank name.");
      if (!(principal > 0)) throw new Error("Amount must be more than ₹0.");
      if (!(rate >= 0 && rate < 50)) throw new Error("Interest rate looks wrong. Use a yearly % like 7.1.");
      if (!ISO.test(start) || !ISO.test(maturity)) throw new Error("Add both dates.");
      if (maturity <= start) throw new Error("Maturity date must be after the start date.");
      const db = getDb();
      if (id) {
        db.prepare("UPDATE fds SET owner=?, bank=?, label=?, principal=?, rate_pct=?, start_date=?, maturity_date=?, notes=? WHERE id=?").run(o, bank, label, principal, rate, start, maturity, notes, id);
        db.prepare("DELETE FROM alerts_sent WHERE fd_id=?").run(id);
      } else {
        db.prepare("INSERT INTO fds (owner, bank, label, principal, rate_pct, start_date, maturity_date, notes) VALUES (?,?,?,?,?,?,?,?)").run(o, bank, label, principal, rate, start, maturity, notes);
      }
      writeSnapshot();
      return done(id ? "FD updated." : "FD added.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function setFdStatusAction(id: number, status: "active" | "withdrawn"): Promise<ActionResult> {
  return guarded(async () => {
    try {
      getDb().prepare("UPDATE fds SET status=? WHERE id=?").run(status, id);
      writeSnapshot();
      return done(status === "withdrawn" ? "Marked as withdrawn." : "Marked as active.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function deleteFdAction(id: number): Promise<ActionResult> {
  return guarded(async () => {
    try {
      getDb().prepare("DELETE FROM fds WHERE id=?").run(id);
      writeSnapshot();
      return done("FD deleted.");
    } catch (e) {
      return fail(e);
    }
  });
}

// ---------- Holdings (stocks, MFs, US) ----------

function upsertInstrument(r: { symbol: string; exchange: string; name: string; assetClass: string; kind: string }): number {
  const db = getDb();
  const currency = r.exchange === "US" ? "USD" : "INR";
  const row = db
    .prepare(
      `INSERT INTO instruments (symbol, exchange, name, asset_class, kind, currency) VALUES (?,?,?,?,?,?)
       ON CONFLICT(symbol, exchange) DO UPDATE SET name = CASE WHEN excluded.name <> excluded.symbol THEN excluded.name ELSE instruments.name END
       RETURNING id`,
    )
    .get(r.symbol, r.exchange, r.name || r.symbol, r.assetClass, r.kind, currency) as { id: number };
  return row.id;
}

export async function saveTradeAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const o = owner(fd);
      const exchange = str(fd, "exchange", 5);
      const symbol = str(fd, "symbol", 20).toUpperCase();
      const name = str(fd, "name", 100) || symbol;
      const type = str(fd, "type", 10) || "buy";
      const qty = numField(fd, "qty");
      const price = numField(fd, "price");
      const fees = numField(fd, "fees") || 0;
      const date = str(fd, "date", 10) || null;
      if (!["NSE", "BSE", "US", "AMFI"].includes(exchange)) throw new Error("Choose where it trades.");
      if (!/^[A-Z0-9.&^_-]{1,20}$/.test(symbol)) throw new Error("Ticker looks wrong. Use the symbol, e.g. RELIANCE, VOO, or the AMFI scheme code for a fund.");
      if (!["buy", "sell", "dividend"].includes(type)) throw new Error("Unknown transaction type.");
      if (type !== "dividend" && !(qty > 0)) throw new Error("Quantity must be more than 0.");
      if (!(price >= 0) || isNaN(price)) throw new Error(type === "dividend" ? "Add the dividend amount." : "Add the price per share/unit.");
      if (date && !ISO.test(date)) throw new Error("Date looks wrong.");
      if (date && date > todayIST()) throw new Error("Date can't be in the future.");
      const kindIn = str(fd, "kind", 10);
      const assetClass = exchange === "AMFI" ? "mf" : exchange === "US" ? "us" : "in_stock";
      const kind = exchange === "AMFI" ? "mf" : kindIn === "etf" ? "etf" : "stock";
      const iid = upsertInstrument({ symbol, exchange, name, assetClass, kind });
      if (type === "sell") {
        const held = buildModel(o).india.concat(buildModel(o).us).find((h) => h.instrumentId === iid)?.qty ?? 0;
        if (qty > held + 1e-9) throw new Error(`You only hold ${held} of ${symbol} under ${loadNames()[o]}.`);
      }
      getDb()
        .prepare("INSERT INTO transactions (owner, instrument_id, date, type, qty, price, fees, source) VALUES (?,?,?,?,?,?,?,'manual')")
        .run(o, iid, date, type, type === "dividend" ? 0 : qty, price, fees);
      writeSnapshot();
      // Fetch a price for a brand-new ticker in the background.
      const hasPrice = getDb().prepare("SELECT 1 FROM prices WHERE instrument_id=?").get(iid);
      if (!hasPrice && !OFFLINE) void refreshPrices().then(() => writeSnapshot()).catch(() => {});
      return done(type === "sell" ? "Sale recorded." : type === "dividend" ? "Dividend recorded." : `${symbol} added.`);
    } catch (e) {
      return fail(e);
    }
  });
}

export async function deleteHoldingAction(instrumentId: number, o: "me" | "partner" | "family"): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const db = getDb();
      if (o === "family") db.prepare("DELETE FROM transactions WHERE instrument_id=?").run(instrumentId);
      else db.prepare("DELETE FROM transactions WHERE instrument_id=? AND owner=?").run(instrumentId, o);
      writeSnapshot();
      return done("Holding removed.");
    } catch (e) {
      return fail(e);
    }
  });
}

/** Fill in the real purchase cost (and optionally date) for a holding imported without one. */
export async function setCostAction(instrumentId: number, o: "me" | "partner", avgCost: number, date: string | null): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (o !== "me" && o !== "partner") throw new Error("Choose whose this is.");
      if (!(avgCost > 0)) throw new Error("Add the average cost per share or unit.");
      if (date && (!ISO.test(date) || date > todayIST())) throw new Error("Date looks wrong.");
      const r = getDb()
        .prepare("UPDATE transactions SET price=?, date=COALESCE(?, date), cost_known=1 WHERE instrument_id=? AND owner=? AND type='buy' AND cost_known=0")
        .run(avgCost, date, instrumentId, o);
      if (r.changes === 0) throw new Error("Nothing to update: this holding already has a cost.");
      writeSnapshot();
      return done("Cost saved. Profit and returns now use it.");
    } catch (e) {
      return fail(e);
    }
  });
}

// ---------- Gold, cash, property ----------

export async function saveGoldAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const id = Number(fd.get("id") || 0);
      const o = owner(fd);
      const description = str(fd, "description", 80) || "24K gold";
      const grams = numField(fd, "grams");
      const date = str(fd, "date", 10) || null;
      const cost = numField(fd, "cost");
      if (!(grams > 0)) throw new Error("Weight must be more than 0 g.");
      if (date && !ISO.test(date)) throw new Error("Date looks wrong.");
      const costVal = isNaN(cost) ? null : cost;
      const db = getDb();
      if (id) db.prepare("UPDATE gold_holdings SET owner=?, description=?, grams=?, purchase_date=?, purchase_price_inr=? WHERE id=?").run(o, description, grams, date, costVal, id);
      else db.prepare("INSERT INTO gold_holdings (owner, description, grams, purchase_date, purchase_price_inr) VALUES (?,?,?,?,?)").run(o, description, grams, date, costVal);
      writeSnapshot();
      return done(id ? "Gold updated." : "Gold added.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function deleteRowAction(table: "gold_holdings" | "cash_accounts" | "property" | "milestones", id: number): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (!["gold_holdings", "cash_accounts", "property", "milestones"].includes(table)) throw new Error("Not allowed");
      getDb().prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
      writeSnapshot();
      return done("Deleted.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function saveCashAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const id = Number(fd.get("id") || 0);
      const o = owner(fd);
      const label = str(fd, "label", 60);
      const balance = numField(fd, "balance");
      const currency = str(fd, "currency", 3) === "USD" ? "USD" : "INR";
      if (!label) throw new Error("Give the account a name, e.g. 'SBI savings'.");
      if (isNaN(balance)) throw new Error("Add the balance.");
      const db = getDb();
      if (id) db.prepare("UPDATE cash_accounts SET owner=?, label=?, balance=?, currency=?, updated_at=? WHERE id=?").run(o, label, balance, currency, todayIST(), id);
      else db.prepare("INSERT INTO cash_accounts (owner, label, balance, currency, updated_at) VALUES (?,?,?,?,?)").run(o, label, balance, currency, todayIST());
      writeSnapshot();
      return done("Saved.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function savePropertyAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const id = Number(fd.get("id") || 0);
      const o = owner(fd);
      const label = str(fd, "label", 80);
      const value = numField(fd, "value");
      if (!label) throw new Error("Give the property a name.");
      if (!(value >= 0)) throw new Error("Add an estimated value.");
      const db = getDb();
      if (id) db.prepare("UPDATE property SET owner=?, label=?, value_inr=?, as_of=? WHERE id=?").run(o, label, value, todayIST(), id);
      else db.prepare("INSERT INTO property (owner, label, value_inr, as_of) VALUES (?,?,?,?)").run(o, label, value, todayIST());
      return done("Saved.");
    } catch (e) {
      return fail(e);
    }
  });
}

// ---------- Plan: benchmarks, targets, monthly amounts, milestones ----------

export async function savePlanAction(rows: { assetClass: string; benchmarkRatePct: number; targetPct: number; monthly: number }[]): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const valid = ["fd", "in_stock", "mf", "us", "gold", "cash"];
      const total = rows.reduce((s, r) => s + r.targetPct, 0);
      if (Math.abs(total - 100) > 0.01) throw new Error(`Targets add up to ${total.toFixed(1)}%. They need to make 100%.`);
      for (const r of rows) {
        if (!valid.includes(r.assetClass)) throw new Error("Unknown asset class");
        if (!(r.benchmarkRatePct >= 0 && r.benchmarkRatePct <= 50)) throw new Error("Expected returns must be between 0% and 50%.");
        if (!(r.targetPct >= 0 && r.targetPct <= 100)) throw new Error("Targets must be between 0% and 100%.");
        if (!(r.monthly >= 0)) throw new Error("Monthly amounts can't be negative.");
      }
      const db = getDb();
      const st = db.prepare("UPDATE asset_class_plan SET benchmark_rate_pct=?, target_pct=?, monthly_contribution=? WHERE asset_class=?");
      db.transaction(() => rows.forEach((r) => st.run(r.benchmarkRatePct, r.targetPct, r.monthly, r.assetClass)))();
      return done("Plan saved.");
    } catch (e) {
      return fail(e);
    }
  });
}

/** Saves the wealth simulator's setup. Everything is cleaned and clamped before it's stored. */
export async function saveSimulatorAction(config: unknown): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const bench = Object.fromEntries(loadPlan().map((p) => [p.assetClass, p.benchmarkRatePct])) as Record<string, number>;
      const clean = parseSimConfig(config, bench as never, Number(todayIST().slice(0, 4)));
      getDb().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(SIM_SETTING_KEY, JSON.stringify(clean));
      return done("Simulator saved.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function saveMilestoneAction(label: string, amount: number): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (!(amount > 0)) throw new Error("Add an amount.");
      getDb().prepare("INSERT INTO milestones (label, amount_inr) VALUES (?,?)").run(label.slice(0, 40) || "Milestone", amount);
      return done("Milestone added.");
    } catch (e) {
      return fail(e);
    }
  });
}

// ---------- Settings ----------

export async function saveSettingsAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const db = getDb();
      const set = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)");
      const premium = numField(fd, "gold_premium_pct");
      const override = str(fd, "gold_override_inr_10g", 12).replace(/[₹,\s]/g, "");
      const idle = numField(fd, "idle_lock_minutes");
      const alertDays = str(fd, "alert_days", 40);
      if (!(premium >= 0 && premium <= 30)) throw new Error("India gold premium should be between 0% and 30%.");
      if (override && !(Number(override) > 0)) throw new Error("Gold override must be a ₹ amount per 10 g.");
      if (!(idle >= 1 && idle <= 240)) throw new Error("Auto-lock must be between 1 and 240 minutes.");
      if (!/^\s*\d+(\s*,\s*\d+)*\s*$/.test(alertDays)) throw new Error("Alert days should look like 30, 7, 1.");
      db.transaction(() => {
        set.run("gold_premium_pct", String(premium));
        set.run("gold_override_inr_10g", override);
        set.run("idle_lock_minutes", String(Math.round(idle)));
        set.run("alert_days", alertDays.replace(/\s/g, ""));
      })();
      setIdleMinutes(idle);
      writeSnapshot();
      return done("Settings saved.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function saveNamesAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      const me = cleanName(fd.get("name_me"), DEFAULT_NAMES.me);
      const partner = cleanName(fd.get("name_partner"), DEFAULT_NAMES.partner);
      if (me.toLowerCase() === partner.toLowerCase()) throw new Error("Use two different names.");
      const set = getDb().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)");
      set.run("name_me", me);
      set.run("name_partner", partner);
      return done("Names saved.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function setIncludePropertyAction(on: boolean): Promise<ActionResult> {
  return guarded(async () => {
    try {
      getDb().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('include_property', ?)").run(on ? "1" : "0");
      return done();
    } catch (e) {
      return fail(e);
    }
  });
}

export async function changePassphraseAction(_: unknown, fd: FormData): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (currentLedger().oneClick) throw new Error("This sample ledger uses a random passphrase. Set your own from the start screen to try this.");
      const cur = String(fd.get("current") ?? "");
      const next = String(fd.get("next") ?? "");
      const confirm = String(fd.get("confirm") ?? "");
      if (next !== confirm) throw new Error("The new passphrases don't match.");
      const r = await changePassphrase(cur, next);
      if (!r.ok) throw new Error(r.error);
      return { ok: true, message: "Passphrase changed. Use the new one next time you unlock." };
    } catch (e) {
      return fail(e);
    }
  });
}

export async function loadDemoAction(): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (!buildModel("family").isEmpty) throw new Error("Demo data can only be loaded into an empty ledger.");
      seedDemo();
      return done("Demo data loaded.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function removeDemoAction(): Promise<ActionResult> {
  return guarded(async () => {
    try {
      removeDemo();
      writeSnapshot();
      return done("Demo data removed. Ready for your real numbers.");
    } catch (e) {
      return fail(e);
    }
  });
}

export async function wipeAllAction(confirmText: string): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (confirmText !== "DELETE EVERYTHING") throw new Error("Type DELETE EVERYTHING to confirm.");
      getDb().exec(`DELETE FROM transactions; DELETE FROM instruments; DELETE FROM fds; DELETE FROM gold_holdings; DELETE FROM cash_accounts;
        DELETE FROM property; DELETE FROM prices; DELETE FROM market; DELETE FROM snapshots; DELETE FROM alerts_sent;`);
      return done("All data deleted.");
    } catch (e) {
      return fail(e);
    }
  });
}

// ---------- Import ----------

export async function previewImportAction(kind: ImportKind, text: string, o: "me" | "partner") {
  return withSession(async () => {
    if (text.length > (DEMO ? DEMO_LIMITS.maxImportChars : 5_000_000)) return { ok: false as const, error: DEMO ? "The demo only takes small files (300 KB)." : "File is too large (5 MB max)." };
    const parsed = parseImport(kind, text);
    // Demat statements list ISINs: match them to NSE tickers / AMFI codes (public bulk lists, searched locally).
    let lookupErrors: string[] = [];
    if (parsed.rows.some((r) => r.isin) && !OFFLINE) lookupErrors = (await resolveIsins(parsed.rows)).errors;
    const db = getDb();
    // Show what will change: current quantity for each symbol under the chosen owner.
    const model = buildModel(o);
    const held = new Map([...model.india, ...model.us].map((h) => [`${h.symbol}|${h.exchange}`, h.qty]));
    const preview = parsed.rows.map((r) => {
      const ownerFor = r.owner ?? o;
      const dup = r.extId ? !!db.prepare("SELECT 1 FROM transactions WHERE source=? AND ext_id=?").get(kind, r.extId) : false;
      return { ...r, owner: ownerFor, currentQty: ownerFor === o ? held.get(`${r.symbol}|${r.exchange}`) ?? 0 : null, duplicate: dup };
    });
    return { ok: true as const, rows: preview, skipped: parsed.skipped, lookupErrors };
  });
}

export async function commitImportAction(kind: ImportKind, rows: (ImportRow & { owner: "me" | "partner"; duplicate?: boolean })[]): Promise<ActionResult> {
  return guarded(async () => {
    try {
      if (!Array.isArray(rows) || rows.length > (DEMO ? 1000 : 50_000)) throw new Error("Too many rows for one import.");
      const db = getDb();
      let added = 0;
      db.transaction(() => {
        const ins = db.prepare("INSERT OR IGNORE INTO transactions (owner, instrument_id, date, type, qty, price, fees, source, ext_id, cost_known) VALUES (?,?,?,?,?,?,?,?,?,?)");
        const clear = db.prepare("DELETE FROM transactions WHERE owner=? AND instrument_id=?");
        // The broker's own latest price, so values show before Ledger fetches prices. A fetched price for the same day wins.
        const seedPrice = db.prepare("INSERT OR IGNORE INTO prices (instrument_id, date, close, prev_close, source) VALUES (?,?,?,NULL,'import')");
        const today = todayIST();
        for (const r of rows) {
          if (r.duplicate) continue;
          if (r.owner !== "me" && r.owner !== "partner") continue;
          const iid = upsertInstrument(r);
          if (r.mode === "holding") clear.run(r.owner, iid);
          if (r.marketPrice && r.marketPrice > 0 && r.marketPrice < 1e7) seedPrice.run(iid, today, r.marketPrice);
          const res = ins.run(r.owner, iid, r.date, r.type, r.qty, r.price, r.fees, kind, r.extId, r.costKnown === false ? 0 : 1);
          added += res.changes;
        }
      })();
      writeSnapshot();
      if (!OFFLINE) void refreshPrices().then(() => writeSnapshot()).catch(() => {});
      return done(`Imported ${added} row${added === 1 ? "" : "s"}. Fetching prices…`);
    } catch (e) {
      return fail(e);
    }
  });
}
