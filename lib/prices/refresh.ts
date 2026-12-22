// End-of-day price refresh. Only ticker symbols / scheme codes ever leave the machine.
// Every outbound request is appended to data/outbound.log so this can be audited.
import "server-only";
import fs from "node:fs";
import YahooFinance from "yahoo-finance2";
import { currentLedger, getDb, ledgerFile, type Ledger } from "../db";
import { OFFLINE } from "../mode";
import { fromUTC } from "../finance/dates";
import { parseAmfi } from "./amfi";
export { parseAmfi };

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

export const MARKET_SYMBOLS: Record<string, string> = {
  USDINR: "USDINR=X",
  GOLD_USD_OZ: "GC=F",
  NIFTY: "^NSEI",
  SPX: "^GSPC",
};

export function logOutbound(line: string) {
  try {
    fs.appendFileSync(ledgerFile("outbound.log"), `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
  } catch {
    /* logging must never break a refresh */
  }
}

async function fetchText(url: string, timeoutMs = 20_000): Promise<string> {
  logOutbound(`GET ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": "ledger-local/1.0" } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

export function yahooSymbol(symbol: string, exchange: string): string {
  if (exchange === "NSE") return `${symbol}.NS`;
  if (exchange === "BSE") return `${symbol}.BO`;
  return symbol;
}

/** Trading date of a quote: India in IST, US in New York (UTC−5 is close enough for a date). */
function quoteDate(t: Date | undefined, currency: string): string {
  const ms = (t ?? new Date()).getTime();
  return fromUTC(ms + (currency === "USD" ? -5 : 5.5) * 3_600_000);
}

interface YQuote {
  symbol: string;
  regularMarketPrice?: number;
  regularMarketPreviousClose?: number;
  regularMarketTime?: Date;
  currency?: string;
}

async function yahooQuotes(symbols: string[]): Promise<Map<string, YQuote>> {
  const out = new Map<string, YQuote>();
  for (let i = 0; i < symbols.length; i += 40) {
    const batch = symbols.slice(i, i + 40);
    logOutbound(`YAHOO quote ${batch.join(",")}`);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = (await yf.quote(batch, { return: "array" })) as YQuote[];
        for (const q of res) out.set(q.symbol, q);
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
      }
    }
    if (lastErr) throw lastErr;
  }
  return out;
}

export interface RefreshResult {
  ok: boolean;
  updated: number;
  failed: string[];
  errors: string[];
}

const running = new WeakMap<Ledger, Promise<RefreshResult>>();

export function refreshPrices(): Promise<RefreshResult> {
  if (OFFLINE) return Promise.resolve({ ok: true, updated: 0, failed: [], errors: [] });
  // Never run two refreshes of one ledger at once (cron + button).
  const ledger = currentLedger();
  let p = running.get(ledger);
  if (!p) {
    p = doRefresh().finally(() => running.delete(ledger));
    running.set(ledger, p);
  }
  return p;
}

async function doRefresh(): Promise<RefreshResult> {
  const db = getDb();
  const result: RefreshResult = { ok: true, updated: 0, failed: [], errors: [] };
  const instruments = db
    .prepare("SELECT DISTINCT i.* FROM instruments i JOIN transactions t ON t.instrument_id = i.id")
    .all() as { id: number; symbol: string; exchange: string; currency: string }[];

  const upsertPrice = db.prepare(
    "INSERT OR REPLACE INTO prices (instrument_id, date, close, prev_close, source, fetched_at) VALUES (?,?,?,?,?,datetime('now'))",
  );
  // A fetched close always replaces the stand-in price that came with an imported file.
  const dropImported = db.prepare("DELETE FROM prices WHERE instrument_id=? AND source='import'");
  const upsertMarket = db.prepare(
    "INSERT OR REPLACE INTO market (key, date, value, prev, source, fetched_at) VALUES (?,?,?,?,?,datetime('now'))",
  );

  // 1) Yahoo: stocks, ETFs, FX, gold, indices.
  const yahooInstr = instruments.filter((i) => i.exchange !== "AMFI");
  const ySyms = [...yahooInstr.map((i) => yahooSymbol(i.symbol, i.exchange)), ...Object.values(MARKET_SYMBOLS)];
  try {
    const quotes = await yahooQuotes(ySyms);
    db.transaction(() => {
      for (const i of yahooInstr) {
        const q = quotes.get(yahooSymbol(i.symbol, i.exchange));
        if (!q?.regularMarketPrice) {
          result.failed.push(i.symbol);
          continue;
        }
        dropImported.run(i.id);
        upsertPrice.run(i.id, quoteDate(q.regularMarketTime, i.currency), q.regularMarketPrice, q.regularMarketPreviousClose ?? null, "yahoo");
        result.updated++;
      }
      for (const [key, sym] of Object.entries(MARKET_SYMBOLS)) {
        const q = quotes.get(sym);
        if (!q?.regularMarketPrice) {
          result.failed.push(sym);
          continue;
        }
        upsertMarket.run(key, quoteDate(q.regularMarketTime, key === "USDINR" ? "INR" : q.currency ?? "USD"), q.regularMarketPrice, q.regularMarketPreviousClose ?? null, "yahoo");
      }
    })();
  } catch (e) {
    result.ok = false;
    result.errors.push(`Yahoo Finance: ${(e as Error).message}`);
  }

  // 2) USD/INR fallback (ECB reference rate) if Yahoo didn't give one today.
  const haveFx = db.prepare("SELECT 1 FROM market WHERE key='USDINR' AND fetched_at > datetime('now','-1 hour')").get();
  if (!haveFx) {
    try {
      const j = JSON.parse(await fetchText("https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR"));
      const prev = db.prepare("SELECT value FROM market WHERE key='USDINR' ORDER BY date DESC LIMIT 1").get() as { value: number } | undefined;
      if (j?.rates?.INR) upsertMarket.run("USDINR", j.date, j.rates.INR, prev?.value ?? null, "frankfurter");
    } catch (e) {
      result.errors.push(`USD/INR fallback: ${(e as Error).message}`);
    }
  }

  // 3) AMFI mutual fund NAVs.
  const funds = instruments.filter((i) => i.exchange === "AMFI");
  if (funds.length) {
    try {
      const navs = parseAmfi(await fetchText("https://portal.amfiindia.com/spages/NAVAll.txt", 45_000));
      const prevStmt = db.prepare("SELECT close FROM prices WHERE instrument_id=? AND date<? ORDER BY date DESC LIMIT 1");
      db.transaction(() => {
        for (const f of funds) {
          const n = navs.get(f.symbol);
          if (!n) {
            result.failed.push(f.symbol);
            continue;
          }
          dropImported.run(f.id);
          const prev = prevStmt.get(f.id, n.date) as { close: number } | undefined;
          upsertPrice.run(f.id, n.date, n.nav, prev?.close ?? null, "amfi");
          result.updated++;
        }
      })();
    } catch (e) {
      result.ok = false;
      result.errors.push(`AMFI: ${(e as Error).message}`);
    }
  }

  if (result.failed.length) result.ok = false;
  logOutbound(`REFRESH done updated=${result.updated} failed=${result.failed.length}${result.failed.length ? " (" + result.failed.join(",") + ")" : ""}`);
  return result;
}

/** Look up a ticker's name for the add-holding form (sends only the ticker). */
export async function lookupName(symbol: string, exchange: string): Promise<{ name: string; price: number | null } | null> {
  if (exchange === "AMFI") {
    const navs = parseAmfi(await fetchText("https://portal.amfiindia.com/spages/NAVAll.txt", 45_000));
    const n = navs.get(symbol);
    return n ? { name: n.name, price: n.nav } : null;
  }
  const q = (await yahooQuotes([yahooSymbol(symbol, exchange)])).get(yahooSymbol(symbol, exchange)) as
    | (YQuote & { shortName?: string; longName?: string })
    | undefined;
  if (!q?.regularMarketPrice) return null;
  return { name: q.longName ?? q.shortName ?? symbol, price: q.regularMarketPrice };
}
