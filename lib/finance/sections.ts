// XIRR for a group of holdings, from their real dated cash flows.
// Mixed-currency groups are converted at today's rate (an approximation: it ignores
// what the rupee did between each purchase and today).
import type { HoldingRow } from "../types";
import { xirr, type CashFlow } from "./xirr";

export function sectionXirr(rows: HoldingRow[], today: string, usdInr: number, as: "native" | "INR" | "USD" = "native"): number | null {
  const factor = (r: HoldingRow) => {
    if (as === "native") return 1;
    if (as === "INR") return r.currency === "USD" ? usdInr : 1;
    return r.currency === "USD" ? 1 : 1 / usdInr;
  };
  const flows: CashFlow[] = [];
  let terminal = 0;
  for (const r of rows) {
    // Holdings without dated purchases can't be placed in time: leave them out (the UI says so).
    if (r.missingPrice || r.missingDate) continue;
    const k = factor(r);
    for (const f of r.flows) flows.push({ date: f.date, amount: f.amount * k });
    terminal += r.value * k;
  }
  if (!flows.length || terminal <= 0) return null;
  return xirr([...flows, { date: today, amount: terminal }]);
}

export function countUndated(rows: HoldingRow[]): number {
  return rows.filter((r) => r.missingDate).length;
}
