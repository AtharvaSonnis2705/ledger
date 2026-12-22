// Pure parsers for the public ISIN lists (NSE equity list, AMFI NAV file).
import { parseAmfi } from "../prices/amfi";

/** NSE's EQUITY_L.csv: SYMBOL, NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE */
export function parseNseList(text: string): Map<string, { symbol: string; name: string }> {
  const map = new Map<string, { symbol: string; name: string }>();
  for (const line of text.split(/\r?\n/).slice(1)) {
    const cols = line.split(",");
    if (cols.length < 7) continue;
    const isin = cols[6].trim();
    if (/^IN[A-Z0-9]{10}$/.test(isin)) map.set(isin, { symbol: cols[0].trim(), name: cols[1].trim() });
  }
  return map;
}

/** AMFI NAVAll.txt carries the growth/payout ISIN and the reinvestment ISIN for every scheme. */
export function parseAmfiIsins(text: string): Map<string, { code: string; name: string }> {
  const names = parseAmfi(text);
  const map = new Map<string, { code: string; name: string }>();
  for (const line of text.split(/\r?\n/)) {
    const cols = line.split(";");
    if (cols.length < 6 || !/^\d+$/.test(cols[0].trim())) continue;
    const code = cols[0].trim();
    const name = names.get(code)?.name ?? cols[3].trim();
    for (const isin of [cols[1], cols[2]]) {
      const i = isin?.trim();
      if (i && /^INF[A-Z0-9]{9}$/.test(i)) map.set(i, { code, name });
    }
  }
  return map;
}
