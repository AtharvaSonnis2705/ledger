// Derive a holding from its transactions: quantity, average cost, FIFO lots
// (for long-term / short-term status) and the cash flows used for XIRR.
import { addMonths, daysBetween, type ISODate } from "./dates";
import type { CashFlow } from "./xirr";

export type TxnType = "buy" | "sell" | "dividend";

export interface Txn {
  date: ISODate | null;
  type: TxnType;
  qty: number;
  price: number;
  fees: number;
  /** false = price is a stand-in (the market price on import), not what was actually paid. */
  costKnown?: boolean;
}

export interface Lot {
  date: ISODate | null;
  qty: number;
  price: number;
}

export interface DerivedHolding {
  qty: number;
  avgCost: number;
  invested: number; // cost basis of what is still held
  lots: Lot[];
  realised: number; // profit booked on sells (average-cost method)
  dividends: number;
  flows: CashFlow[]; // buys negative, sells/dividends positive (no terminal value)
  costUnknown: boolean;
}

export function deriveHolding(txns: Txn[]): DerivedHolding {
  // Unknown dates sort first (they are older than anything we know about).
  const sorted = [...txns].sort((a, b) => (a.date ?? "") .localeCompare(b.date ?? ""));
  let qty = 0;
  let invested = 0;
  let realised = 0;
  let dividends = 0;
  const lots: Lot[] = [];
  const flows: CashFlow[] = [];

  for (const t of sorted) {
    if (t.type === "buy") {
      qty += t.qty;
      invested += t.qty * t.price + t.fees;
      lots.push({ date: t.date, qty: t.qty, price: t.price });
      flows.push({ date: t.date, amount: -(t.qty * t.price + t.fees) });
    } else if (t.type === "sell") {
      const sellQty = Math.min(t.qty, qty);
      const avg = qty > 0 ? invested / qty : 0;
      realised += sellQty * t.price - t.fees - sellQty * avg;
      invested -= sellQty * avg;
      qty -= sellQty;
      let left = sellQty;
      while (left > 1e-9 && lots.length) {
        const lot = lots[0];
        const take = Math.min(lot.qty, left);
        lot.qty -= take;
        left -= take;
        if (lot.qty <= 1e-9) lots.shift();
      }
      flows.push({ date: t.date, amount: sellQty * t.price - t.fees });
    } else if (t.type === "dividend") {
      // For dividends, `price` holds the total amount received.
      dividends += t.price;
      flows.push({ date: t.date, amount: t.price });
    }
  }

  if (qty < 1e-9) {
    qty = 0;
    invested = 0;
  }
  const costUnknown = sorted.some((t) => t.type === "buy" && t.costKnown === false);
  return { qty, avgCost: qty > 0 ? invested / qty : 0, invested, lots, realised, dividends, flows, costUnknown };
}

export type TermStatus =
  | { kind: "LT" }
  | { kind: "ST"; daysToLT: number }
  | { kind: "Mixed"; daysToLT: number }
  | { kind: "Unknown" };

/** Long-term after 12 months for Indian equity, 24 months for US (foreign) shares. */
export function termStatus(lots: Lot[], today: ISODate, market: "IN" | "US"): TermStatus {
  if (lots.length === 0) return { kind: "Unknown" };
  if (lots.some((l) => l.date === null)) return { kind: "Unknown" };
  const months = market === "IN" ? 12 : 24;
  // Long-term means held for MORE than the period: LT from the day after the anniversary.
  const ltDates = lots.map((l) => addMonths(l.date!, months));
  const isLT = ltDates.map((d) => today > d);
  if (isLT.every(Boolean)) return { kind: "LT" };
  const pending = ltDates.filter((_, i) => !isLT[i]).map((d) => daysBetween(today, d) + 1);
  const daysToLT = Math.min(...pending);
  return isLT.some(Boolean) ? { kind: "Mixed", daysToLT } : { kind: "ST", daysToLT };
}
