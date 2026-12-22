// Matches ISINs from demat statements to NSE tickers (shares) and AMFI scheme codes (funds).
// Both sources are public bulk files: NSE's list of every listed company and AMFI's NAV file.
// They are downloaded whole and searched here, so nothing about the holdings is sent anywhere.
import "server-only";
import { logOutbound } from "../prices/refresh";
import { parseAmfiIsins, parseNseList } from "./isin";
import type { ImportRow } from "./parse";

const DAY = 24 * 3_600_000;
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";

interface Cache {
  nse?: { at: number; map: Map<string, { symbol: string; name: string }> };
  amfi?: { at: number; map: Map<string, { code: string; name: string }> };
}
const g = globalThis as unknown as { __ledgerIsin?: Cache };
const cache: Cache = (g.__ledgerIsin ??= {});

async function get(url: string, ua?: string): Promise<string> {
  logOutbound(`GET ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000), headers: { "User-Agent": ua ?? "ledger-local/1.0", Accept: "text/csv,text/plain,*/*" } });
  if (!res.ok) throw new Error(`${new URL(url).host} → HTTP ${res.status}`);
  return res.text();
}

async function nseMap() {
  if (!cache.nse || Date.now() - cache.nse.at > DAY) {
    cache.nse = { at: Date.now(), map: parseNseList(await get("https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv", BROWSER_UA)) };
  }
  return cache.nse.map;
}

async function amfiMap() {
  if (!cache.amfi || Date.now() - cache.amfi.at > DAY) {
    cache.amfi = { at: Date.now(), map: parseAmfiIsins(await get("https://portal.amfiindia.com/spages/NAVAll.txt")) };
  }
  return cache.amfi.map;
}

/**
 * Replaces ISINs with tickers / scheme codes in place. Rows that can't be matched keep the ISIN
 * (marked resolved=false): they still import, valued at the file's market price.
 */
export async function resolveIsins(rows: ImportRow[]): Promise<{ errors: string[] }> {
  const errors: string[] = [];
  const needEq = rows.some((r) => r.isin?.startsWith("INE"));
  const needMf = rows.some((r) => r.isin?.startsWith("INF"));
  const [eq, mf] = await Promise.all([
    needEq ? nseMap().catch((e: Error) => (errors.push(`NSE list: ${e.message}`), null)) : null,
    needMf ? amfiMap().catch((e: Error) => (errors.push(`AMFI list: ${e.message}`), null)) : null,
  ]);
  for (const r of rows) {
    if (!r.isin) continue;
    if (r.isin.startsWith("INF")) {
      const hit = mf?.get(r.isin);
      if (hit) Object.assign(r, { symbol: hit.code, name: hit.name, exchange: "AMFI", resolved: true });
      else r.resolved = false;
    } else {
      const hit = eq?.get(r.isin);
      if (hit) Object.assign(r, { symbol: hit.symbol, name: hit.name, exchange: "NSE", resolved: true });
      else r.resolved = false;
    }
  }
  return { errors };
}
