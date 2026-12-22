// Cumulative fixed deposit maths, the way Indian banks (SBI and most others) do it:
//  - tenure under 181 days: simple interest
//  - otherwise: compounded quarterly for each full quarter, then simple interest
//    on the compounded amount for the remaining days (actual/365).
import { addMonths, daysBetween, fyRange, fyStartYear, maxDate, minDate, type ISODate } from "./dates";

export interface FDInput {
  principal: number;
  ratePct: number; // annual, e.g. 7.1
  startDate: ISODate;
  maturityDate: ISODate;
}

const SIMPLE_INTEREST_MAX_DAYS = 180;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Full quarters elapsed between start and end, and the leftover days after them. */
export function quartersAndDays(start: ISODate, end: ISODate): { quarters: number; days: number } {
  let q = 0;
  while (addMonths(start, 3 * (q + 1)) <= end) q++;
  const anchor = addMonths(start, 3 * q);
  return { quarters: q, days: daysBetween(anchor, end) };
}

/**
 * Value of the deposit on `on` (principal + interest accrued so far), capped at maturity.
 * Uses the deposit's full tenure to decide simple vs compound, as banks do.
 */
export function fdValueAt(fd: FDInput, on: ISODate): number {
  const { principal, ratePct, startDate, maturityDate } = fd;
  if (on <= startDate) return principal;
  const end = minDate(on, maturityDate);
  const r = ratePct / 100;
  const tenureDays = daysBetween(startDate, maturityDate);

  if (tenureDays <= SIMPLE_INTEREST_MAX_DAYS) {
    return round2(principal * (1 + (r * daysBetween(startDate, end)) / 365));
  }
  const { quarters, days } = quartersAndDays(startDate, end);
  const compounded = principal * Math.pow(1 + r / 4, quarters);
  return round2(compounded * (1 + (r * days) / 365));
}

export function fdMaturityAmount(fd: FDInput): number {
  return fdValueAt(fd, fd.maturityDate);
}

/** Interest accrued within [from, to] (inclusive window, clipped to the deposit's life). */
export function fdInterestBetween(fd: FDInput, from: ISODate, to: ISODate): number {
  const a = maxDate(from, fd.startDate);
  const b = minDate(to, fd.maturityDate);
  if (b <= a) return 0;
  return round2(fdValueAt(fd, b) - fdValueAt(fd, a));
}

/**
 * Interest accrued in an Indian financial year (1 Apr – 31 Mar).
 * The FY window ends at 1 Apr of the next year so no day is lost between years.
 */
export function fdInterestInFY(fd: FDInput, fyStart: number): number {
  const { start } = fyRange(fyStart);
  const nextStart = fyRange(fyStart + 1).start;
  return fdInterestBetween(fd, start, nextStart);
}

export interface FDStats {
  maturityAmount: number;
  totalInterest: number;
  interestToDate: number;
  valueToday: number;
  daysTotal: number;
  daysElapsed: number;
  daysLeft: number;
  pctComplete: number; // 0..1
  effectiveYieldPct: number; // annualised, compounding included
  isMatured: boolean;
}

export function fdStats(fd: FDInput, today: ISODate): FDStats {
  const maturityAmount = fdMaturityAmount(fd);
  const valueToday = fdValueAt(fd, today);
  const daysTotal = Math.max(1, daysBetween(fd.startDate, fd.maturityDate));
  const daysElapsed = Math.min(daysTotal, Math.max(0, daysBetween(fd.startDate, today)));
  const daysLeft = Math.max(0, daysBetween(today, fd.maturityDate));
  const years = daysTotal / 365;
  const effectiveYieldPct = (Math.pow(maturityAmount / fd.principal, 1 / years) - 1) * 100;
  return {
    maturityAmount,
    totalInterest: round2(maturityAmount - fd.principal),
    interestToDate: round2(valueToday - fd.principal),
    valueToday,
    daysTotal,
    daysElapsed,
    daysLeft,
    pctComplete: daysElapsed / daysTotal,
    effectiveYieldPct,
    isMatured: today >= fd.maturityDate,
  };
}

/** All FYs touched by a set of deposits, oldest first. */
export function fyYearsSpanned(fds: FDInput[]): number[] {
  if (fds.length === 0) return [];
  const first = Math.min(...fds.map((f) => fyStartYear(f.startDate)));
  const last = Math.max(...fds.map((f) => fyStartYear(f.maturityDate)));
  const out: number[] = [];
  for (let y = first; y <= last; y++) out.push(y);
  return out;
}
