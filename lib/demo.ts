// Fictional demo data so every screen can be seen and tested before real data goes in.
// Dates are relative to today so the "maturing soon" and "matured" states always exist.
import "server-only";
import { getDb } from "./db";
import { buildModel, writeSnapshot } from "./model";
import type { Owner } from "./types";
import { addDays, todayIST } from "./finance/dates";

type Inst = [symbol: string, exchange: "NSE" | "US" | "AMFI", name: string, cls: "in_stock" | "mf" | "us", kind: "stock" | "etf" | "mf", price: number, prev: number];

const INSTRUMENTS: Inst[] = [
  ["RELIANCE", "NSE", "Reliance Industries", "in_stock", "stock", 1341.6, 1335.7],
  ["TCS", "NSE", "Tata Consultancy Services", "in_stock", "stock", 3215.4, 3240.1],
  ["INFY", "NSE", "Infosys", "in_stock", "stock", 1612.3, 1598.0],
  ["HINDUNILVR", "NSE", "Hindustan Unilever", "in_stock", "stock", 2385.6, 2391.2],
  ["SBIN", "NSE", "State Bank of India", "in_stock", "stock", 902.5, 896.35],
  ["NTPC", "NSE", "NTPC", "in_stock", "stock", 338.9, 341.15],
  ["LT", "NSE", "Larsen & Toubro", "in_stock", "stock", 3890.0, 3861.5],
  ["120716", "AMFI", "UTI Nifty 50 Index Fund – Direct – Growth", "mf", "mf", 181.0474, 180.2211],
  ["122639", "AMFI", "Parag Parikh Flexi Cap Fund – Direct – Growth", "mf", "mf", 88.4127, 88.0193],
  ["VOO", "US", "Vanguard S&P 500 ETF", "us", "etf", 671.2, 680.95],
  ["QQQM", "US", "Invesco NASDAQ 100 ETF", "us", "etf", 262.4, 266.1],
  ["KO", "US", "Coca-Cola", "us", "stock", 71.24, 70.88],
  ["COST", "US", "Costco Wholesale", "us", "stock", 912.4, 905.15],
];

// owner, symbol, daysAgo (null = imported without a date), qty, price
const TRADES: [string, string, number | null, number, number][] = [
  ["me", "RELIANCE", 540, 20, 1250],
  ["me", "TCS", 300, 8, 3950],
  ["me", "INFY", 410, 15, 1480],
  ["me", "LT", 90, 4, 3600],
  ["me", "120716", 700, 820.5, 142.3],
  ["me", "120716", 365, 300, 165.8],
  ["me", "VOO", 480, 6, 470],
  ["me", "QQQM", 380, 10, 196],
  ["me", "KO", 720, 32, 60.4],
  ["me", "COST", 150, 2, 846.3],
  ["partner", "RELIANCE", 900, 30, 1180],
  ["partner", "SBIN", 820, 60, 610],
  ["partner", "HINDUNILVR", null, 25, 2510],
  ["partner", "NTPC", 610, 120, 355],
  ["partner", "122639", 1000, 1240.6, 55.2],
];

function loadDemo() {
  const db = getDb();
  const today = todayIST();
  const d = (n: number) => addDays(today, n);

  db.transaction(() => {
    const insInst = db.prepare(
      "INSERT INTO instruments (symbol, exchange, name, asset_class, kind, currency) VALUES (?,?,?,?,?,?) ON CONFLICT(symbol, exchange) DO UPDATE SET name=excluded.name RETURNING id",
    );
    const insPrice = db.prepare("INSERT OR IGNORE INTO prices (instrument_id, date, close, prev_close, source) VALUES (?,?,?,?, 'demo')");
    const ids = new Map<string, number>();
    for (const [sym, ex, name, cls, kind, price, prev] of INSTRUMENTS) {
      const { id } = insInst.get(sym, ex, name, cls, kind, ex === "US" ? "USD" : "INR") as { id: number };
      ids.set(sym, id);
      insPrice.run(id, d(-1), price, prev);
    }
    const insTx = db.prepare(
      "INSERT INTO transactions (owner, instrument_id, date, type, qty, price, fees, source, is_demo) VALUES (?,?,?,?,?,?,0,'demo',1)",
    );
    for (const [owner, sym, ago, qty, price] of TRADES) insTx.run(owner, ids.get(sym), ago === null ? null : d(-ago), "buy", qty, price);
    insTx.run("me", ids.get("INFY"), d(-120), "sell", 5, 1720);

    const insFd = db.prepare(
      "INSERT INTO fds (owner, bank, label, principal, rate_pct, start_date, maturity_date, notes, is_demo) VALUES (?,?,?,?,?,?,?,?,1)",
    );
    const fds: [string, string, string, number, number, number, number][] = [
      ["me", "HDFC Bank", "1-year FD", 200000, 7.1, -300, 65],
      ["me", "Unity Small Finance Bank", "2-year FD", 300000, 8.25, -120, 610],
      ["me", "State Bank of India", "1-year FD", 150000, 6.8, -360, 5],
      ["partner", "State Bank of India", "2-year FD", 400000, 7.05, -500, 230],
      ["partner", "State Bank of India", "3-year FD", 250000, 6.9, -1065, 30],
      ["partner", "HDFC Bank", "2-year FD", 350000, 7.25, -400, 330],
      ["partner", "Unity Small Finance Bank", "2-year FD", 450000, 8.5, -60, 670],
      ["partner", "State Bank of India", "1-year FD", 100000, 6.5, -380, -15],
    ];
    for (const [owner, bank, label, p, r, s, m] of fds) insFd.run(owner, bank, label, p, r, d(s), d(m), "");

    const insGold = db.prepare(
      "INSERT INTO gold_holdings (owner, description, grams, purchase_date, purchase_price_inr, is_demo) VALUES (?,?,?,?,?,1)",
    );
    insGold.run("me", "24K coin, 10 g", 10, d(-800), 62000);
    insGold.run("partner", "24K bar, 20 g", 20, d(-1200), 105000);

    const insCash = db.prepare("INSERT INTO cash_accounts (owner, label, balance, currency, updated_at, is_demo) VALUES (?,?,?,?,?,1)");
    insCash.run("me", "Savings account", 120000, "INR", today);
    insCash.run("me", "US broker cash", 150, "USD", today);
    insCash.run("partner", "Savings account", 240000, "INR", today);

    db.prepare("INSERT INTO property (owner, label, value_inr, as_of, is_demo) VALUES ('partner', 'Family flat (estimate)', 8500000, ?, 1)").run(today);

    const insM = db.prepare("INSERT OR IGNORE INTO market (key, date, value, prev, source) VALUES (?,?,?,?,'demo')");
    insM.run("USDINR", d(-1), 92.98, 92.87);
    insM.run("GOLD_USD_OZ", d(-1), 3783.3, 3770.9);
    insM.run("NIFTY", d(-1), 25698.9, 25648.5);
    insM.run("SPX", d(-1), 7297.07, 7405.98);
  })();
}

/** A gentle made-up history so the trend line has something to draw in demo mode. */
function demoHistory(currentByOwnerClass: { owner: string; cls: string; value: number }[]) {
  const db = getDb();
  const today = todayIST();
  const ins = db.prepare("INSERT OR IGNORE INTO snapshots (date, owner, asset_class, value_inr) VALUES (?,?,?,?)");
  db.transaction(() => {
    for (let i = 400; i >= 1; i--) {
      const wobble = 1 - i * 0.00045 + Math.sin(i / 9) * 0.012 + Math.sin(i / 31) * 0.018;
      for (const r of currentByOwnerClass) {
        const f = r.cls === "fd" || r.cls === "cash" ? 1 - i * 0.0001 : wobble;
        ins.run(addDays(today, -i), r.owner, r.cls, Math.max(0, r.value * f));
      }
    }
  })();
}

/** Fills the current ledger with the sample data and a trend line. */
export function seedDemo() {
  loadDemo();
  writeSnapshot();
  demoHistory((["me", "partner"] as Owner[]).flatMap((o) => buildModel(o).classes.map((c) => ({ owner: o, cls: c.assetClass, value: c.valueInr }))));
}

export function removeDemo() {
  const db = getDb();
  db.transaction(() => {
    db.exec(`
      DELETE FROM transactions WHERE is_demo=1;
      DELETE FROM fds WHERE is_demo=1;
      DELETE FROM gold_holdings WHERE is_demo=1;
      DELETE FROM cash_accounts WHERE is_demo=1;
      DELETE FROM property WHERE is_demo=1;
      DELETE FROM instruments WHERE id NOT IN (SELECT instrument_id FROM transactions);
      DELETE FROM prices WHERE source='demo';
      DELETE FROM market WHERE source='demo';
      DELETE FROM snapshots;
      DELETE FROM alerts_sent;
    `);
  })();
}
