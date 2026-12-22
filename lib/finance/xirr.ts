// XIRR: the annual rate r that makes the present value of dated cash flows zero.
// Same convention as Excel/Sheets XIRR: (1 + r)^(days/365).
import { daysBetween, type ISODate } from "./dates";

export interface CashFlow {
  date: ISODate | null; // null = unknown date (imported holding without history)
  amount: number; // negative = money in (buy), positive = money out (sell, dividend, current value)
}

function npv(rate: number, flows: { t: number; amount: number }[]): number {
  return flows.reduce((s, f) => s + f.amount / Math.pow(1 + rate, f.t), 0);
}

function dnpv(rate: number, flows: { t: number; amount: number }[]): number {
  return flows.reduce((s, f) => s - (f.t * f.amount) / Math.pow(1 + rate, f.t + 1), 0);
}

/** Returns the annual rate as a fraction (0.12 = 12%), or null if it can't be computed. */
export function xirr(cashflows: CashFlow[]): number | null {
  if (cashflows.length < 2 || cashflows.some((c) => c.date === null)) return null;
  const nonZero = cashflows.filter((c) => c.amount !== 0);
  if (!nonZero.some((c) => c.amount < 0) || !nonZero.some((c) => c.amount > 0)) return null;

  const d0 = cashflows.reduce((m, c) => (c.date! < m ? c.date! : m), cashflows[0].date!);
  const flows = cashflows.map((c) => ({ t: daysBetween(d0, c.date!) / 365, amount: c.amount }));
  // Everything on one day: no time passed, return is undefined.
  if (flows.every((f) => f.t === 0)) return null;

  // Newton-Raphson from a reasonable guess.
  let r = 0.1;
  for (let i = 0; i < 100; i++) {
    const v = npv(r, flows);
    const d = dnpv(r, flows);
    if (!isFinite(v) || !isFinite(d) || d === 0) break;
    const next = r - v / d;
    if (next <= -0.9999) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }

  // Bisection fallback over a wide bracket.
  let lo = -0.9999;
  let hi = 100;
  let flo = npv(lo, flows);
  const fhi = npv(hi, flows);
  if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid, flows);
    if (Math.abs(fm) < 1e-7 || hi - lo < 1e-12) return mid;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

/**
 * What the money would be worth today had every invested rupee grown at `ratePct`.
 * Only the "money in / money out" flows are used (not the terminal current-value flow).
 */
export function benchmarkValue(flows: CashFlow[], ratePct: number, today: ISODate): number | null {
  if (flows.some((f) => f.date === null)) return null;
  const r = ratePct / 100;
  return flows.reduce((s, f) => s + -f.amount * Math.pow(1 + r, daysBetween(f.date!, today) / 365), 0);
}
