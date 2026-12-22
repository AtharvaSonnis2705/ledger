import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { cleanName, detectKind, findHeaderRow, parseImport, trimToHeader } from "@/lib/import/parse";
import { parseAmfiIsins, parseNseList } from "@/lib/import/isin";
import { deriveHolding } from "@/lib/finance/holdings";
import { readXlsxRows, rowsToCsv } from "@/lib/import/xlsx";

const fx = (f: string) => path.join(__dirname, "fixtures", f);

describe("INDmoney holdings report", () => {
  const csv = fs.readFileSync(fx("indmoney-holdings.csv"), "utf8");

  it("is recognised automatically", () => {
    expect(detectKind(csv)).toBe("indmoney");
  });

  it("reads '($) Cost Price' as the average price and keeps the market price", () => {
    const { rows } = parseImport("indmoney", csv);
    const dis = rows.find((r) => r.symbol === "DIS")!;
    expect(dis).toMatchObject({ exchange: "US", assetClass: "us", qty: 2.5, price: 180.25, marketPrice: 230.1, mode: "holding", date: null });
  });

  it("leaves out fully sold positions (quantity 1e-09) and imports the rest", () => {
    const { rows, skipped } = parseImport("indmoney", csv);
    expect(rows.map((r) => r.symbol)).toEqual(["DIS", "IWM", "JNJ"]);
    expect(skipped.map((s) => s.reason)).toEqual(["PFE: fully sold (quantity is 0)", "F: fully sold (quantity is 0)"]);
  });

  it("marks ETFs and trusts, keeps fractional quantities", () => {
    const { rows } = parseImport("indmoney", csv);
    expect(rows.find((r) => r.symbol === "IWM")!.kind).toBe("etf");
    expect(rows.find((r) => r.symbol === "JNJ")!.kind).toBe("stock");
    expect(rows.find((r) => r.symbol === "JNJ")!.qty).toBeCloseTo(12.345678901, 9);
  });
});

describe("Excel (.xlsx) import", () => {
  const rows = readXlsxRows(new Uint8Array(fs.readFileSync(fx("indmoney-holdings.xlsx"))));

  it("reads shared and inline strings and numbers", () => {
    expect(rows[3].slice(0, 4)).toEqual(["Symbol", "Name", "Quantity", "($) Cost Price"]);
    expect(rows[4].slice(0, 4)).toEqual(["DIS", "Walt Disney", "2.5", "180.25"]);
    expect(rows[5][2]).toBe("0"); // 1.0000000000000001E-9 → 0
  });

  it("finds the header below the title rows, dropping the account number", () => {
    expect(findHeaderRow(rows)).toBe(3);
    const csv = rowsToCsv(rows.slice(findHeaderRow(rows)));
    expect(csv).not.toContain("Account Number");
    expect(csv).not.toContain("000000000");
  });

  it("gives the same holdings as the CSV version (Total row ignored)", () => {
    const fromXlsx = parseImport("indmoney", rowsToCsv(rows.slice(findHeaderRow(rows))));
    const fromCsv = parseImport("indmoney", fs.readFileSync(fx("indmoney-holdings.csv"), "utf8"));
    const pick = (r: { symbol: string; qty: number; price: number; marketPrice?: number }) => [r.symbol, r.qty, r.price, r.marketPrice];
    expect(fromXlsx.rows.map(pick)).toEqual(fromCsv.rows.map(pick));
    // Only the two fully sold rows are reported: the Total row and disclaimer lines are ignored quietly.
    expect(fromXlsx.skipped.map((s) => s.reason)).toEqual(["PFE: fully sold (quantity is 0)", "F: fully sold (quantity is 0)"]);
  });
});

describe("other formats still work", () => {
  it("detects the Ledger template and Zerodha files", () => {
    expect(detectKind(fs.readFileSync(fx("generic-import.csv"), "utf8"))).toBe("generic");
    expect(detectKind("symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id\n")).toBe("zerodha_tradebook");
    expect(detectKind("Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L,Net chg.,Day chg.\nSBIN,10,700,800,8000,1000,1,1\n")).toBe("zerodha_holdings");
  });

  it("drops title rows above a CSV header too", () => {
    const t = trimToHeader("My report\nAccount,12345\nSymbol,Name,Quantity\nAAPL,Apple,1\n");
    expect(t.split(/\r?\n/)[0]).toBe("Symbol,Name,Quantity");
  });

  it("Zerodha holdings: skips sold rows, keeps LTP", () => {
    const { rows, skipped } = parseImport("zerodha_holdings", "Instrument,Qty.,Avg. cost,LTP\nSBIN,10,700,812.5\nPIDILITIND,0,20,21\n");
    expect(rows[0]).toMatchObject({ symbol: "SBIN", qty: 10, price: 700, marketPrice: 812.5 });
    expect(skipped[0].reason).toContain("fully sold");
  });
});

describe("Bank demat statement (HDFC Bank)", () => {
  const csv = fs.readFileSync(fx("demat-statement.csv"), "utf8");

  it("is recognised as a demat statement, not INDmoney (₹ columns, ISINs)", () => {
    expect(detectKind(csv)).toBe("demat");
    expect(detectKind(fs.readFileSync(fx("indmoney-holdings.csv"), "utf8"))).toBe("indmoney");
  });

  it("imports shares without a cost, valued at the file's market price", () => {
    const { rows } = parseImport("demat", csv);
    const bi = rows.find((r) => r.isin === "INE216A01030")!;
    expect(bi).toMatchObject({ exchange: "NSE", assetClass: "in_stock", qty: 5, price: 900, costKnown: false, marketPrice: 900, mode: "holding", name: "Britannia Industries Limited" });
  });

  it("keeps a real cost when the file has one", () => {
    const titan = parseImport("demat", csv).rows.find((r) => r.isin === "INE280A01028")!;
    expect(titan).toMatchObject({ price: 350, costKnown: true, marketPrice: 300 });
  });

  it("treats INF… ISINs as mutual funds and leaves out zero-quantity rows", () => {
    const { rows, skipped } = parseImport("demat", csv);
    expect(rows.find((r) => r.isin === "INF999X01011")).toMatchObject({ exchange: "AMFI", assetClass: "mf", kind: "mf", qty: 10.5 });
    expect(rows).toHaveLength(4);
    expect(skipped.map((s) => s.reason)).toEqual(["Pidilite Industries Limited: fully sold (quantity is 0)"]);
  });
});

describe("ISIN lists", () => {
  it("NSE list maps ISIN → symbol and name", () => {
    const m = parseNseList("SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOCK, ISIN NUMBER, FACE VALUE\nBRITANNIA,Britannia Industries Limited,EQ,01-JAN-2000,2,1,INE216A01030,2\n");
    expect(m.get("INE216A01030")).toEqual({ symbol: "BRITANNIA", name: "Britannia Industries Limited" });
  });

  it("AMFI file maps both ISIN columns → scheme code", () => {
    const m = parseAmfiIsins("Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date\n999001;INF999X01011;-;Sample Flexi Cap Fund;Regular Plan;Growth Option;208.2;05-Dec-2026\n");
    expect(m.get("INF999X01011")).toEqual({ code: "999001", name: "Sample Flexi Cap Fund – Regular Plan – Growth Option" });
  });

  it("cleans demat security names", () => {
    expect(cleanName("BRITANNIA INDUSTRIES LIMITED - EQ NEW FV RE.2/-")).toBe("Britannia Industries Limited");
    expect(cleanName("MARICO LIMITED - NEW EQ RS. 2/-")).toBe("Marico Limited");
    expect(cleanName("Already Fine Ltd")).toBe("Already Fine Ltd");
  });
});

describe("holdings without a cost", () => {
  it("are flagged so profit isn't shown as real profit", () => {
    const h = deriveHolding([{ date: null, type: "buy", qty: 5, price: 900, fees: 0, costKnown: false }]);
    expect(h.costUnknown).toBe(true);
    expect(deriveHolding([{ date: "2025-01-01", type: "buy", qty: 1, price: 1, fees: 0 }]).costUnknown).toBe(false);
  });
});
