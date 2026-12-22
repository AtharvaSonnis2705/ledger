// CSV importers. Files are parsed in memory and never written to disk.
// Header matching is forgiving because broker exports change column names over time.
import Papa from "papaparse";

export type ImportKind = "zerodha_holdings" | "zerodha_tradebook" | "indmoney" | "demat" | "generic";

export interface ImportRow {
  symbol: string;
  exchange: "NSE" | "BSE" | "US" | "AMFI";
  name: string;
  assetClass: "in_stock" | "mf" | "us";
  kind: "stock" | "etf" | "mf";
  date: string | null;
  type: "buy" | "sell";
  qty: number;
  price: number;
  fees: number;
  extId: string | null;
  owner?: "me" | "partner";
  /** Latest price from the broker's file, used until Ledger fetches its own. */
  marketPrice?: number;
  /** False when the file has no purchase cost (e.g. inherited shares): `price` is then the file's market price. */
  costKnown?: boolean;
  /** ISIN from demat statements, kept until it is matched to a ticker / AMFI code. */
  isin?: string;
  /** Set after matching: false if no NSE ticker / AMFI code was found for the ISIN. */
  resolved?: boolean;
  /** "holding" rows replace the owner's existing position; "trade" rows are added. */
  mode: "holding" | "trade";
}

export interface ImportParse {
  rows: ImportRow[];
  skipped: { line: number; reason: string }[];
}

function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pick(row: Record<string, string>, ...names: string[]): string | undefined {
  const keys = Object.keys(row);
  for (const n of names) {
    const k = keys.find((key) => norm(key) === norm(n));
    if (k !== undefined && row[k] !== undefined && String(row[k]).trim() !== "") return String(row[k]).trim();
  }
  return undefined;
}

function num(s: string | undefined): number {
  if (s === undefined) return NaN;
  return Number(s.replace(/[₹$,\s]/g, ""));
}

/** Accepts 2025-03-14, 14-03-2025, 14/03/2025, 14-Mar-2025. */
export function parseDate(s: string | undefined): string | null {
  if (!s) return null;
  const t = s.trim().slice(0, 10);
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const mon: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  m = s.trim().match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})/);
  if (m && mon[m[2].toLowerCase()]) return `${m[3]}-${mon[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  return null;
}

// Column names that mark the header row of a broker export.
const HEADER_MARKERS = ["symbol", "ticker", "instrument", "tradingsymbol", "stocksymbol", "stock", "tradedate", "schemecode", "isin", "isincode"];

/** Indian ISINs: INE… = shares, INF… = mutual funds. */
export const ISIN_RE = /^IN[EF][A-Z0-9]{9}$/;

function stripBom(s: string) {
  return s.replace(/^﻿/, "");
}

/** Index of the header row: the first row naming a symbol-like column. Rows above it (report titles, account numbers) are dropped. */
export function findHeaderRow(rows: string[][]): number {
  const i = rows.findIndex((r) => r.filter((c) => c && c.trim()).length >= 3 && r.some((c) => HEADER_MARKERS.includes(norm(c ?? ""))));
  if (i >= 0) return i;
  const j = rows.findIndex((r) => r.filter((c) => c && c.trim()).length >= 3);
  return Math.max(0, j);
}

/** Keeps only the header row and what follows it. Used in the browser before anything is sent. */
export function trimToHeader(csvText: string): string {
  const rows = Papa.parse<string[]>(stripBom(csvText), { skipEmptyLines: true }).data;
  return Papa.unparse(rows.slice(findHeaderRow(rows)));
}

function parseCsv(text: string): Record<string, string>[] {
  return Papa.parse<Record<string, string>>(trimToHeader(text), { header: true, skipEmptyLines: true }).data;
}

/** Guesses which kind of export this is from its header row. */
export function detectKind(csvText: string): ImportKind | null {
  const rows = Papa.parse<string[]>(stripBom(csvText), { skipEmptyLines: true, preview: 60 }).data;
  const h = findHeaderRow(rows);
  const rawHeader = rows[h] ?? [];
  const header = rawHeader.map((c) => norm(c ?? ""));
  const has = (...names: string[]) => names.some((n) => header.includes(norm(n)));
  const body = rows.map((r) => r.join(",")).join("\n").toLowerCase();
  // Demat statements list ISINs (INE…/INF…) where brokers list tickers.
  const firstCells = rows.slice(h + 1, h + 6).map((r) => (r[0] ?? "").trim());
  const isinRows = firstCells.filter((c) => ISIN_RE.test(c)).length;
  if (has("asset_class") && has("owner")) return "generic";
  if (has("trade_id", "trade_type") && has("trade_date")) return "zerodha_tradebook";
  if (isinRows > 0 && isinRows >= firstCells.filter(Boolean).length / 2) return "demat";
  if (rawHeader.some((c) => (c ?? "").includes("($)")) || body.includes("indmoney")) return "indmoney";
  if (has("Instrument", "Avg. cost", "Quantity Available", "Average Price")) return "zerodha_holdings";
  return null;
}

/** "BRITANNIA INDUSTRIES LIMITED - EQ NEW FV RE.2/-" → "Britannia Industries Limited". */
export function cleanName(raw: string): string {
  const base = raw.replace(/\s+-\s+(NEW\s+)?EQ\b.*$/i, "").replace(/\s+/g, " ").trim();
  if (base !== base.toUpperCase()) return base;
  return base.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Ltd|Limited)\b/g, (m) => m);
}

/** Quantities below this are leftovers of a sold position (brokers export them as 1e-09). */
const DUST = 1e-6;

export function parseImport(kind: ImportKind, text: string): ImportParse {
  const data = parseCsv(text);
  const rows: ImportRow[] = [];
  const skipped: ImportParse["skipped"] = [];

  data.forEach((r, i) => {
    const line = i + 2;
    // Notes and disclaimers (text in a single cell) and summary rows ("Total") aren't holdings.
    const filled = Object.values(r).filter((v) => v !== undefined && v !== null && String(v).trim() !== "");
    if (filled.length < 2) return;
    const first = filled[0];
    if (first && /^(grand\s+)?totals?\b/i.test(String(first).trim())) return;
    try {
      if (kind === "zerodha_holdings") {
        const symbol = pick(r, "Instrument", "Symbol", "Tradingsymbol");
        const qty = num(pick(r, "Qty.", "Quantity Available", "Quantity", "Qty"));
        const avg = num(pick(r, "Avg. cost", "Average Price", "Avg cost", "Avg. price"));
        if (!symbol) return skipped.push({ line, reason: "No symbol" });
        if (qty >= 0 && qty < DUST) return skipped.push({ line, reason: `${symbol}: fully sold (quantity is 0)` });
        if (!(qty > 0) || !(avg >= 0)) return skipped.push({ line, reason: `${symbol}: missing quantity or average cost` });
        const clean = symbol.replace(/-(BE|EQ|BZ|SM)$/i, "").toUpperCase();
        const ltp = num(pick(r, "LTP", "Previous Closing Price", "Close Price"));
        rows.push({ symbol: clean, exchange: "NSE", name: clean, assetClass: "in_stock", kind: "stock", date: null, type: "buy", qty, price: avg, fees: 0, extId: null, marketPrice: ltp > 0 ? ltp : undefined, mode: "holding" });
      } else if (kind === "zerodha_tradebook") {
        const symbol = pick(r, "symbol", "Tradingsymbol");
        const segment = (pick(r, "segment") ?? "EQ").toUpperCase();
        if (segment !== "EQ") return skipped.push({ line, reason: `${symbol ?? "?"}: ${segment} segment isn't supported (only equity)` });
        const type = (pick(r, "trade_type", "Trade Type", "type") ?? "").toLowerCase();
        const qty = num(pick(r, "quantity", "Qty"));
        const price = num(pick(r, "price"));
        const date = parseDate(pick(r, "trade_date", "Trade Date", "order_execution_time"));
        const exchange = (pick(r, "exchange") ?? "NSE").toUpperCase() === "BSE" ? "BSE" : "NSE";
        if (!symbol || !(qty > 0) || !(price > 0) || !date || (type !== "buy" && type !== "sell"))
          return skipped.push({ line, reason: `${symbol ?? "?"}: incomplete trade` });
        rows.push({ symbol: symbol.toUpperCase(), exchange, name: symbol.toUpperCase(), assetClass: "in_stock", kind: "stock", date, type, qty, price, fees: 0, extId: pick(r, "trade_id") ?? null, mode: "trade" });
      } else if (kind === "indmoney") {
        const symbol = pick(r, "Ticker", "Symbol", "Stock Symbol", "Stock");
        const qty = num(pick(r, "Quantity", "Units", "Shares", "Qty"));
        // INDmoney's holdings report calls the average price "($) Cost Price".
        const price = num(pick(r, "($) Cost Price", "Cost Price", "Average Buy Price", "Avg Buy Price", "Avg. Price", "Average Price", "Avg Cost", "Buy Price", "Price"));
        if (!symbol) return; // blank or total rows at the end
        if (qty >= 0 && qty < DUST) return skipped.push({ line, reason: `${symbol}: fully sold (quantity is 0)` });
        const date = parseDate(pick(r, "Date", "Trade Date", "Buy Date", "Order Date"));
        const typeRaw = (pick(r, "Type", "Transaction Type", "Side") ?? "buy").toLowerCase();
        const type = typeRaw.includes("sell") ? "sell" : "buy";
        if (!symbol || !(qty > 0) || !(price > 0)) return skipped.push({ line, reason: `${symbol ?? "?"}: missing ticker, quantity or price` });
        const name = pick(r, "Name", "Stock Name", "Company") ?? symbol.toUpperCase();
        const isEtf = /\betf\b|fund|trust/i.test(name);
        const mkt = num(pick(r, "($) Market Price", "Market Price", "Current Price", "LTP"));
        rows.push({ symbol: symbol.toUpperCase(), exchange: "US", name, assetClass: "us", kind: isEtf ? "etf" : "stock", date, type, qty, price, fees: 0, extId: pick(r, "Order ID", "Transaction ID") ?? null, marketPrice: mkt > 0 ? mkt : undefined, mode: date ? "trade" : "holding" });
      } else if (kind === "demat") {
        // Bank / CDSL demat holding statement: ISIN, name, quantity, often no cost (inherited or transferred shares).
        const code = (pick(r, "ISIN", "ISIN Code", "Symbol", "Security ISIN") ?? "").toUpperCase();
        const rawName = pick(r, "Name", "Security Name", "Company Name", "Scheme Name") ?? code;
        const qty = num(pick(r, "Quantity", "Qty", "Units", "Free Balance", "Current Balance", "Total Balance"));
        const cost = num(pick(r, "(₹) Cost Price", "Cost Price", "Average Cost", "Avg Cost", "Purchase Price"));
        const mkt = num(pick(r, "(₹) Market Price", "Market Price", "Closing Price", "Rate", "NAV"));
        if (!code) return;
        if (!ISIN_RE.test(code)) return skipped.push({ line, reason: `${code}: not an Indian ISIN` });
        if (qty >= 0 && qty < DUST) return skipped.push({ line, reason: `${cleanName(rawName)}: fully sold (quantity is 0)` });
        if (!(qty > 0)) return skipped.push({ line, reason: `${cleanName(rawName)}: missing quantity` });
        const costKnown = cost > 0;
        if (!costKnown && !(mkt > 0)) return skipped.push({ line, reason: `${cleanName(rawName)}: no cost and no market price in the file` });
        const isFund = code.startsWith("INF");
        rows.push({
          symbol: code,
          exchange: isFund ? "AMFI" : "NSE",
          name: cleanName(rawName),
          assetClass: isFund ? "mf" : "in_stock",
          kind: isFund ? "mf" : "stock",
          date: parseDate(pick(r, "Date", "Purchase Date", "Acquisition Date")),
          type: "buy",
          qty,
          price: costKnown ? cost : mkt,
          fees: 0,
          extId: null,
          marketPrice: mkt > 0 ? mkt : undefined,
          costKnown,
          isin: code,
          mode: "holding",
        });
      } else {
        // generic template
        const symbol = pick(r, "symbol");
        const cls = (pick(r, "asset_class") ?? "").toLowerCase();
        const owner = (pick(r, "owner") ?? "").toLowerCase();
        const qty = num(pick(r, "qty", "quantity", "units"));
        const price = num(pick(r, "price", "avg_price", "average_price"));
        const type = (pick(r, "type") ?? "buy").toLowerCase();
        if (!symbol) return skipped.push({ line, reason: "No symbol" });
        if (!["in_stock", "mf", "us"].includes(cls)) return skipped.push({ line, reason: `${symbol}: asset_class must be in_stock, mf or us` });
        if (owner && owner !== "me" && owner !== "partner") return skipped.push({ line, reason: `${symbol}: owner must be me or partner` });
        if (qty >= 0 && qty < DUST) return skipped.push({ line, reason: `${symbol}: quantity is 0` });
        if (!(qty > 0) || !(price >= 0)) return skipped.push({ line, reason: `${symbol}: missing qty or price` });
        if (type !== "buy" && type !== "sell") return skipped.push({ line, reason: `${symbol}: type must be buy or sell` });
        const exchange = cls === "mf" ? "AMFI" : cls === "us" ? "US" : (pick(r, "exchange") ?? "NSE").toUpperCase() === "BSE" ? "BSE" : "NSE";
        const date = parseDate(pick(r, "date"));
        rows.push({
          symbol: symbol.toUpperCase(),
          exchange,
          name: pick(r, "name") ?? symbol.toUpperCase(),
          assetClass: cls as ImportRow["assetClass"],
          kind: cls === "mf" ? "mf" : (pick(r, "kind") ?? "stock").toLowerCase() === "etf" ? "etf" : "stock",
          date,
          type,
          qty,
          price,
          fees: num(pick(r, "fees")) || 0,
          extId: null,
          owner: owner ? (owner as "me" | "partner") : undefined,
          mode: date ? "trade" : "holding",
        });
      }
    } catch (e) {
      skipped.push({ line, reason: (e as Error).message });
    }
  });
  return { rows, skipped };
}

export const GENERIC_TEMPLATE = [
  "owner,asset_class,symbol,name,exchange,kind,date,type,qty,price,fees",
  "partner,in_stock,SBIN,State Bank of India,NSE,stock,2024-05-14,buy,10,780,0",
  "partner,mf,122639,Parag Parikh Flexi Cap Fund – Direct – Growth,AMFI,mf,,buy,120.5,150.2,0",
  "me,us,VOO,Vanguard S&P 500 ETF,US,etf,2025-02-03,buy,2,520,0",
].join("\n");
