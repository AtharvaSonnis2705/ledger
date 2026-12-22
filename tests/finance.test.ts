import { describe, expect, it } from "vitest";
import { addMonths, daysBetween, fyStartYear, todayIST } from "@/lib/finance/dates";
import { fdInterestInFY, fdMaturityAmount, fdStats, fdValueAt, fyYearsSpanned, quartersAndDays } from "@/lib/finance/fd";
import { benchmarkValue, xirr } from "@/lib/finance/xirr";
import { formatYears, futureValue, solveGoal, yearByYear } from "@/lib/finance/goal";
import { formatINR, formatINRShort, formatPct, formatUSD, formatUSDShort } from "@/lib/finance/format";
import { deriveHolding, termStatus } from "@/lib/finance/holdings";
import { allocation, crossingYears, indiaGoldPer10g, project } from "@/lib/finance/market";

describe("dates", () => {
  it("counts days across a leap year", () => {
    expect(daysBetween("2024-01-01", "2025-01-01")).toBe(366);
  });
  it("clamps month ends", () => {
    expect(addMonths("2025-01-31", 1)).toBe("2025-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
  });
  it("finds the Indian FY", () => {
    expect(fyStartYear("2026-03-31")).toBe(2025);
    expect(fyStartYear("2026-04-01")).toBe(2026);
  });
  it("uses IST for today", () => {
    // 20:00 UTC on 5 Dec is already 6 Dec in India.
    expect(todayIST(new Date("2026-12-05T20:00:00Z"))).toBe("2026-12-06");
  });
});

describe("FD maths (bank method)", () => {
  const oneYear = { principal: 100000, ratePct: 7, startDate: "2025-01-01", maturityDate: "2026-01-01" };

  it("1 year at 7% compounds quarterly to ₹1,07,185.90 (matches the SBI calculator's ₹1,07,186)", () => {
    expect(fdMaturityAmount(oneYear)).toBe(107185.9);
  });

  it("400 days: 4 quarters, then 35 days of simple interest", () => {
    const fd = { principal: 100000, ratePct: 7, startDate: "2025-01-01", maturityDate: "2026-02-05" };
    expect(quartersAndDays(fd.startDate, fd.maturityDate)).toEqual({ quarters: 4, days: 35 });
    expect(fdMaturityAmount(fd)).toBe(107905.37);
  });

  it("under 181 days uses simple interest", () => {
    const fd = { principal: 100000, ratePct: 6, startDate: "2025-01-01", maturityDate: "2025-04-01" };
    expect(fdMaturityAmount(fd)).toBe(101479.45);
  });

  it("value is principal before start and capped at maturity", () => {
    expect(fdValueAt(oneYear, "2024-12-01")).toBe(100000);
    expect(fdValueAt(oneYear, "2030-01-01")).toBe(107185.9);
  });

  it("FY interest across all years adds up to total interest", () => {
    const fd = { principal: 250000, ratePct: 7.1, startDate: "2025-06-15", maturityDate: "2027-09-20" };
    const years = fyYearsSpanned([fd]);
    expect(years).toEqual([2025, 2026, 2027]);
    const total = years.reduce((s, y) => s + fdInterestInFY(fd, y), 0);
    expect(total).toBeCloseTo(fdMaturityAmount(fd) - fd.principal, 1);
  });

  it("FY interest is zero outside the deposit's life", () => {
    expect(fdInterestInFY(oneYear, 2030)).toBe(0);
  });

  it("stats: days left, progress, effective yield", () => {
    const s = fdStats(oneYear, "2025-07-02");
    expect(s.daysTotal).toBe(365);
    expect(s.daysElapsed).toBe(182);
    expect(s.daysLeft).toBe(183);
    expect(s.isMatured).toBe(false);
    expect(s.effectiveYieldPct).toBeCloseTo(7.186, 2);
    expect(fdStats(oneYear, "2026-01-01").isMatured).toBe(true);
  });
});

describe("XIRR", () => {
  it("matches Excel's documented example (37.34%)", () => {
    const r = xirr([
      { date: "2008-01-01", amount: -10000 },
      { date: "2008-03-01", amount: 2750 },
      { date: "2008-10-30", amount: 4250 },
      { date: "2009-02-15", amount: 3250 },
      { date: "2009-04-01", amount: 2750 },
    ]);
    expect(r).toBeCloseTo(0.373362535, 6);
  });

  it("one buy, one value over a leap year", () => {
    const r = xirr([
      { date: "2020-01-01", amount: -10000 },
      { date: "2021-01-01", amount: 11000 },
    ]);
    expect(r).toBeCloseTo(0.0997135859, 8);
  });

  it("handles losses", () => {
    const r = xirr([
      { date: "2024-01-01", amount: -10000 },
      { date: "2025-01-01", amount: 8000 },
    ])!;
    expect(r).toBeLessThan(0);
    expect(r).toBeCloseTo(Math.pow(0.8, 365 / 366) - 1, 6);
  });

  it("returns null when a date is unknown or flows are one-sided", () => {
    expect(xirr([{ date: null, amount: -1 }, { date: "2025-01-01", amount: 2 }])).toBeNull();
    expect(xirr([{ date: "2024-01-01", amount: 5 }, { date: "2025-01-01", amount: 2 }])).toBeNull();
  });

  it("benchmark value grows each buy at the benchmark rate", () => {
    const v = benchmarkValue([{ date: "2024-01-01", amount: -100000 }], 12, "2025-01-01")!;
    expect(v).toBeCloseTo(100000 * Math.pow(1.12, 366 / 365), 2);
  });
});

describe("goal calculator", () => {
  const base = { pv: 100000, pmt: 0, ratePct: 12, years: 10, goal: 0 };

  it("solves the goal (future value)", () => {
    const r = solveGoal("goal", base);
    expect(r.ok && r.value).toBeCloseTo(310584.82, 1);
  });

  it("solves years, round-trip", () => {
    const r = solveGoal("years", { ...base, goal: 310584.82 });
    expect(r.ok && r.value).toBeCloseTo(10, 4);
  });

  it("solves years with a monthly SIP", () => {
    const goal = futureValue(3500000, 20000, 12, 6.75);
    const r = solveGoal("years", { pv: 3500000, pmt: 20000, ratePct: 12, years: 0, goal });
    expect(r.ok && r.value).toBeCloseTo(6.75, 6);
  });

  it("solves the monthly amount, round-trip", () => {
    const goal = futureValue(500000, 25000, 11, 8);
    const r = solveGoal("pmt", { pv: 500000, pmt: 0, ratePct: 11, years: 8, goal });
    expect(r.ok && r.value).toBeCloseTo(25000, 4);
  });

  it("solves the starting amount, round-trip", () => {
    const goal = futureValue(750000, 10000, 9, 5);
    const r = solveGoal("pv", { pv: 0, pmt: 10000, ratePct: 9, years: 5, goal });
    expect(r.ok && r.value).toBeCloseTo(750000, 2);
  });

  it("solves the rate, round-trip", () => {
    const goal = futureValue(1000000, 15000, 13.5, 12);
    const r = solveGoal("ratePct", { pv: 1000000, pmt: 15000, ratePct: 0, years: 12, goal });
    expect(r.ok && r.value).toBeCloseTo(13.5, 6);
  });

  it("handles 0% return", () => {
    expect(futureValue(1000, 100, 0, 1)).toBe(2200);
    const r = solveGoal("years", { pv: 1000, pmt: 100, ratePct: 0, years: 0, goal: 2200 });
    expect(r.ok && r.value).toBeCloseTo(1, 9);
  });

  it("goal already reached = 0 years", () => {
    const r = solveGoal("years", { pv: 5000000, pmt: 0, ratePct: 10, years: 0, goal: 1000000 });
    expect(r).toEqual({ ok: true, field: "years", value: 0 });
  });

  it("unreachable goal explains why", () => {
    const r = solveGoal("years", { pv: 0, pmt: 0, ratePct: 10, years: 0, goal: 1000000 });
    expect(r.ok).toBe(false);
  });

  it("rejects negatives", () => {
    expect(solveGoal("goal", { ...base, pmt: -5 }).ok).toBe(false);
  });

  it("year-by-year table ends at the future value", () => {
    const rows = yearByYear(100000, 5000, 12, 5);
    expect(rows).toHaveLength(5);
    expect(rows[4].end).toBeCloseTo(futureValue(100000, 5000, 12, 5), 2);
  });

  it("formats years and months", () => {
    expect(formatYears(6.75)).toBe("6 yr 9 mo");
    expect(formatYears(2)).toBe("2 years");
    expect(formatYears(0.5)).toBe("6 months");
  });
});

describe("formatting", () => {
  it("uses lakh/crore grouping", () => {
    expect(formatINR(4218300)).toBe("₹42,18,300");
    expect(formatINR(999)).toBe("₹999");
    expect(formatINR(123456789.5, { decimals: 2 })).toBe("₹12,34,56,789.50");
    expect(formatINR(-1200)).toBe("−₹1,200");
    expect(formatINR(12400, { sign: true })).toBe("+₹12,400");
    expect(formatINR(0, { sign: true })).toBe("₹0");
  });
  it("short forms", () => {
    expect(formatINRShort(4218300)).toBe("₹42.18L");
    expect(formatINRShort(12000000)).toBe("₹1.2Cr");
    expect(formatINRShort(250000)).toBe("₹2.5L");
    expect(formatUSDShort(49620)).toBe("$49.6K");
    expect(formatUSD(49620)).toBe("$49,620");
    expect(formatUSD(-3.5, { decimals: 2 })).toBe("−$3.50");
  });
  it("percentages", () => {
    expect(formatPct(3.456, { sign: true })).toBe("+3.5%");
    expect(formatPct(-0.04)).toBe("0.0%");
    expect(formatPct(null)).toBe("—");
  });
});

describe("holdings", () => {
  it("average cost, FIFO lots and realised profit", () => {
    const h = deriveHolding([
      { date: "2024-01-01", type: "buy", qty: 10, price: 100, fees: 0 },
      { date: "2024-06-01", type: "buy", qty: 10, price: 200, fees: 0 },
      { date: "2025-01-01", type: "sell", qty: 5, price: 300, fees: 0 },
    ]);
    expect(h.qty).toBe(15);
    expect(h.avgCost).toBe(150);
    expect(h.invested).toBe(2250);
    expect(h.realised).toBe(750);
    expect(h.lots).toEqual([
      { date: "2024-01-01", qty: 5, price: 100 },
      { date: "2024-06-01", qty: 10, price: 200 },
    ]);
  });
  it("fully sold holding is empty", () => {
    const h = deriveHolding([
      { date: "2024-01-01", type: "buy", qty: 3, price: 10, fees: 0 },
      { date: "2024-02-01", type: "sell", qty: 3, price: 12, fees: 0 },
    ]);
    expect(h.qty).toBe(0);
    expect(h.invested).toBe(0);
  });
  it("long-term after 12 months (India) / 24 months (US)", () => {
    const lots = [{ date: "2025-01-01", qty: 1, price: 1 }];
    expect(termStatus(lots, "2026-01-01", "IN")).toEqual({ kind: "ST", daysToLT: 1 });
    expect(termStatus(lots, "2026-01-02", "IN")).toEqual({ kind: "LT" });
    expect(termStatus(lots, "2026-01-02", "US").kind).toBe("ST");
    expect(termStatus([{ date: null, qty: 1, price: 1 }], "2026-01-02", "IN")).toEqual({ kind: "Unknown" });
  });
});

describe("market maths", () => {
  it("gold: global spot to Indian ₹/10g", () => {
    expect(indiaGoldPer10g(2000, 83, 0)).toBeCloseTo(53370.24, 2);
    expect(indiaGoldPer10g(2000, 83, 6)).toBeCloseTo(53370.24 * 1.06, 2);
  });
  it("allocation, drift and money to move", () => {
    const a = allocation({ fd: 60, us: 40 }, { fd: 50, us: 50 });
    expect(a.total).toBe(100);
    expect(a.rows[0]).toMatchObject({ key: "fd", pct: 60, driftPct: 10, toMove: -10 });
    expect(a.rows[1]).toMatchObject({ key: "us", pct: 40, driftPct: -10, toMove: 10 });
  });
  it("allocation with nothing in it doesn't divide by zero", () => {
    expect(allocation({ fd: 0 }).rows[0].pct).toBe(0);
  });
  it("projection matches the goal maths for a single class", () => {
    const pts = project([{ key: "x", current: 100000, ratePct: 12, monthly: 5000 }], 5);
    expect(pts[5].total).toBeCloseTo(futureValue(100000, 5000, 12, 5), 2);
  });
  it("finds when a milestone is crossed", () => {
    const y = crossingYears([{ key: "x", current: 100000, ratePct: 12, monthly: 0 }], 310584.82)!;
    expect(y).toBeCloseTo(10, 1);
    expect(crossingYears([{ key: "x", current: 1, ratePct: 0, monthly: 0 }], 100)).toBeNull();
  });
});
