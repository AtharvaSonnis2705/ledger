import { describe, expect, it } from "vitest";
import { futureValue } from "@/lib/finance/goal";
import { realReturnPct, simulate, type SimInput } from "@/lib/finance/simulator";
import { defaultSimConfig, parseSimConfig } from "@/lib/simulator-config";

const BASE = 2026;
const base = (over: Partial<SimInput> = {}): SimInput => ({
  baseYear: BASE,
  years: 30,
  inflationPct: 6,
  assets: [],
  order: [],
  withdrawal: { yearly: 0, startYear: null, endYear: null },
  oneOffs: [],
  sips: [],
  ...over,
});
const noNaN = (o: unknown) => JSON.stringify(o, (_, v) => (typeof v === "number" && !Number.isFinite(v) ? "BAD" : v)).includes("BAD") === false;

describe("wealth simulator", () => {
  it("all-zero / empty inputs give zeros and no NaN", () => {
    const r = simulate(base({ assets: [{ key: "fd", start: 0, ratePct: 0 }], sips: [{ id: "s", name: "", monthly: 0, startYear: 0, ratePct: 0, stepUpPct: 0, stopAfterYears: null }] }));
    expect(r.rows).toHaveLength(30);
    expect(r.at(30).nominal).toBe(0);
    expect(r.firstShortYear).toBeNull();
    expect(noNaN(r.rows)).toBe(true);
  });

  it("garbage inputs are sanitised, not propagated", () => {
    const r = simulate(base({ inflationPct: NaN, assets: [{ key: "us", start: Number("abc"), ratePct: Infinity }], withdrawal: { yearly: -5, startYear: null, endYear: null } }));
    expect(noNaN(r.rows)).toBe(true);
    expect(r.at(10).nominal).toBe(0);
  });

  it("one asset with no withdrawals matches the goal calculator's future value", () => {
    const r = simulate(base({ assets: [{ key: "mf", start: 1_000_000, ratePct: 12 }] }));
    expect(r.at(10).nominal).toBeCloseTo(futureValue(1_000_000, 0, 12, 10), 2);
    expect(r.at(30).nominal).toBeCloseTo(futureValue(1_000_000, 0, 12, 30), 0);
  });

  it("today's-rupee value is nominal divided by (1 + inflation)^years", () => {
    const r = simulate(base({ assets: [{ key: "mf", start: 1_000_000, ratePct: 12 }] }));
    expect(r.at(10).real).toBeCloseTo(r.at(10).nominal / Math.pow(1.06, 10), 4);
    expect(realReturnPct(12, 6)).toBeCloseTo((1.12 / 1.06 - 1) * 100, 10);
  });

  it("withdrawals empty Cash before touching FDs", () => {
    const r = simulate(base({
      inflationPct: 0,
      assets: [{ key: "fd", start: 1_000_000, ratePct: 0 }, { key: "cash", start: 500_000, ratePct: 0 }],
      order: ["cash", "fd"],
      withdrawal: { yearly: 300_000, startYear: null, endYear: null },
    }));
    expect(r.rows[0].byAsset).toEqual({ fd: 1_000_000, cash: 200_000 });
    expect(r.rows[1].byAsset.cash).toBeCloseTo(0, 6);
    expect(r.rows[1].byAsset.fd).toBeCloseTo(900_000, 6);
  });

  it("the yearly withdrawal rises with inflation (year 10 = amount × 1.06^9)", () => {
    const r = simulate(base({ assets: [{ key: "cash", start: 1e9, ratePct: 0 }], withdrawal: { yearly: 720_000, startYear: null, endYear: null } }));
    expect(r.rows[0].withdrawn).toBeCloseTo(720_000, 4);
    expect(r.rows[9].withdrawn).toBeCloseTo(720_000 * Math.pow(1.06, 9), 4);
  });

  it("withdrawal start and end years are respected", () => {
    const r = simulate(base({ inflationPct: 0, assets: [{ key: "cash", start: 1e9, ratePct: 0 }], withdrawal: { yearly: 100_000, startYear: 2029, endYear: 2030 } }));
    expect(r.rows.map((y) => Math.round(y.withdrawn)).slice(0, 5)).toEqual([0, 0, 100_000, 100_000, 0]);
  });

  it("a one-off spread over years 1–3 takes a third each year (inflated)", () => {
    const r = simulate(base({ assets: [{ key: "cash", start: 1e8, ratePct: 0 }], oneOffs: [{ id: "r", name: "Renovation", amount: 2_000_000, fromYear: 2027, toYear: 2029 }] }));
    const third = 2_000_000 / 3;
    expect(r.rows[0].withdrawn).toBeCloseTo(third, 4);
    expect(r.rows[1].withdrawn).toBeCloseTo(third * 1.06, 4);
    expect(r.rows[2].withdrawn).toBeCloseTo(third * 1.06 ** 2, 4);
    expect(r.rows[3].withdrawn).toBe(0);
  });

  it("a SIP starts in its start year, steps up yearly, and matches the SIP formula without a step-up", () => {
    const flat = simulate(base({ years: 10, sips: [{ id: "a", name: "A", monthly: 10_000, startYear: 2027, ratePct: 12, stepUpPct: 0, stopAfterYears: null }] }));
    expect(flat.at(10).nominal).toBeCloseTo(futureValue(0, 10_000, 12, 10), 2);
    const later = simulate(base({ years: 10, sips: [{ id: "a", name: "A", monthly: 10_000, startYear: 2029, ratePct: 12, stepUpPct: 10, stopAfterYears: 2 }] }));
    expect(later.rows.map((y) => Math.round(y.sipIn)).slice(0, 5)).toEqual([0, 0, 120_000, 132_000, 0]);
    expect(later.totalSip).toBeCloseTo(252_000, 4);
  });

  it("SIP pots are drawn only after every asset is empty", () => {
    const r = simulate(base({
      inflationPct: 0,
      years: 3,
      assets: [{ key: "cash", start: 100_000, ratePct: 0 }],
      withdrawal: { yearly: 150_000, startYear: null, endYear: null },
      sips: [{ id: "s", name: "S", monthly: 50_000, startYear: 2027, ratePct: 0, stepUpPct: 0, stopAfterYears: 1 }],
    }));
    expect(r.rows[0].byAsset.cash).toBeCloseTo(0, 6);
    expect(r.rows[0].bySip.s).toBeCloseTo(600_000 - 50_000, 6);
    expect(r.firstShortYear).toBeNull();
  });

  it("detects the first year money runs short, and never goes negative", () => {
    const r = simulate(base({ inflationPct: 0, assets: [{ key: "cash", start: 1_000_000, ratePct: 0 }], withdrawal: { yearly: 400_000, startYear: null, endYear: null } }));
    expect(r.firstShortYear).toBe(2029);
    expect(r.rows[2].shortfall).toBeCloseTo(200_000, 4);
    expect(Math.min(...r.rows.map((y) => y.end))).toBeGreaterThanOrEqual(0);
  });
});

describe("simulator config", () => {
  const bench = { fd: 6.25, in_stock: 12, mf: 12, us: 12, gold: 8, cash: 3 };

  it("malformed saved JSON falls back to defaults", () => {
    expect(parseSimConfig("{not json", bench, BASE)).toEqual(defaultSimConfig(bench));
    expect(parseSimConfig(null, bench, BASE)).toEqual(defaultSimConfig(bench));
    expect(parseSimConfig("[1,2]", bench, BASE)).toEqual(defaultSimConfig(bench));
  });

  it("cleans and clamps every field", () => {
    const c = parseSimConfig(
      JSON.stringify({
        years: 999,
        inflationPct: 80,
        rates: { us: "15", gold: "x" },
        startOverrides: { fd: 500000, mf: "" },
        order: ["gold", "bogus", "gold"],
        withdrawal: { yearly: "720000", startYear: 1990, endYear: "" },
        oneOffs: [{ name: "MBA", amount: 2000000, fromYear: 2029, toYear: 2028 }],
        sips: [{ name: "", monthly: -5, ratePct: 99 }],
      }),
      bench,
      BASE,
    );
    expect(c.years).toBe(30);
    expect(c.inflationPct).toBe(20);
    expect(c.rates.us).toBe(15);
    expect(c.rates.gold).toBe(8);
    expect(c.startOverrides).toMatchObject({ fd: 500000, mf: null });
    expect(c.order).toEqual(["gold", "cash", "fd", "mf", "in_stock", "us"]);
    expect(c.withdrawal).toEqual({ yearly: 720000, startYear: 2027, endYear: null });
    expect(c.oneOffs[0]).toMatchObject({ name: "MBA", fromYear: 2028, toYear: 2029 });
    expect(c.sips[0]).toMatchObject({ name: "SIP 1", monthly: 0, ratePct: 50, startYear: 2027 });
  });
});
