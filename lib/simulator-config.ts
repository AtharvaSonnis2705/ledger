// The simulator's saved setup (settings key "simulator_v1"). Parsing never throws:
// anything missing or malformed falls back to a sensible default.
import { clampNum, type SimOneOff, type SimSip } from "./finance/simulator";
import { ASSET_CLASSES, type AssetClass } from "./types";

export const SIM_SETTING_KEY = "simulator_v1";
export const SIM_DEFAULT_ORDER: AssetClass[] = ["cash", "fd", "mf", "in_stock", "us", "gold"];
export const SIM_HORIZONS = [10, 20, 30, 40] as const;
const MAX_LIST = 25;

export interface SimConfig {
  version: 1;
  years: number;
  inflationPct: number;
  rates: Record<AssetClass, number>;
  /** null = use what Ledger holds today. */
  startOverrides: Record<AssetClass, number | null>;
  order: AssetClass[];
  withdrawal: { yearly: number; startYear: number | null; endYear: number | null };
  oneOffs: SimOneOff[];
  sips: SimSip[];
}

export function defaultSimConfig(benchmarks: Record<AssetClass, number>): SimConfig {
  return {
    version: 1,
    years: 30,
    inflationPct: 6,
    rates: { ...benchmarks },
    startOverrides: Object.fromEntries(ASSET_CLASSES.map((c) => [c, null])) as Record<AssetClass, number | null>,
    order: [...SIM_DEFAULT_ORDER],
    withdrawal: { yearly: 0, startYear: null, endYear: null },
    oneOffs: [],
    sips: [],
  };
}

const str = (v: unknown, max = 40) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const id = (v: unknown, i: number) => (typeof v === "string" && /^[\w-]{1,40}$/.test(v) ? v : `item-${i}`);
const yearOrNull = (v: unknown, lo: number, hi: number) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(clampNum(v, lo, hi)));

/** Accepts a JSON string or an object; returns a complete, safe config. */
export function parseSimConfig(raw: unknown, benchmarks: Record<AssetClass, number>, baseYear: number): SimConfig {
  const d = defaultSimConfig(benchmarks);
  let o: Record<string, unknown> = {};
  try {
    const v = typeof raw === "string" ? (raw ? JSON.parse(raw) : {}) : raw;
    if (v && typeof v === "object" && !Array.isArray(v)) o = v as Record<string, unknown>;
  } catch {
    return d;
  }
  const lo = baseYear + 1;
  const hi = baseYear + 60;

  const years = SIM_HORIZONS.includes(Number(o.years) as (typeof SIM_HORIZONS)[number]) ? Number(o.years) : d.years;
  const inflationPct = clampNum(o.inflationPct, 0, 20, d.inflationPct);

  const rIn = (o.rates ?? {}) as Record<string, unknown>;
  const rates = Object.fromEntries(ASSET_CLASSES.map((c) => [c, clampNum(rIn[c], -50, 50, d.rates[c])])) as Record<AssetClass, number>;

  const sIn = (o.startOverrides ?? {}) as Record<string, unknown>;
  const startOverrides = Object.fromEntries(
    ASSET_CLASSES.map((c) => [c, sIn[c] === null || sIn[c] === undefined || sIn[c] === "" || !Number.isFinite(Number(sIn[c])) ? null : clampNum(sIn[c], 0, 1e13)]),
  ) as Record<AssetClass, number | null>;

  const oIn = Array.isArray(o.order) ? (o.order as unknown[]).filter((k): k is AssetClass => ASSET_CLASSES.includes(k as AssetClass)) : [];
  const order = [...new Set([...oIn, ...SIM_DEFAULT_ORDER])];

  const wIn = (o.withdrawal ?? {}) as Record<string, unknown>;
  const withdrawal = {
    yearly: clampNum(wIn.yearly, 0, 1e12),
    startYear: yearOrNull(wIn.startYear, lo, hi),
    endYear: yearOrNull(wIn.endYear, lo, hi),
  };

  const oneOffs: SimOneOff[] = (Array.isArray(o.oneOffs) ? (o.oneOffs as Record<string, unknown>[]) : []).slice(0, MAX_LIST).map((x, i) => {
    const from = yearOrNull(x?.fromYear, lo, hi) ?? lo;
    const to = yearOrNull(x?.toYear, lo, hi) ?? from;
    return { id: id(x?.id, i), name: str(x?.name) || "Expense", amount: clampNum(x?.amount, 0, 1e12), fromYear: Math.min(from, to), toYear: Math.max(from, to) };
  });

  const sips: SimSip[] = (Array.isArray(o.sips) ? (o.sips as Record<string, unknown>[]) : []).slice(0, MAX_LIST).map((x, i) => ({
    id: id(x?.id, i),
    name: str(x?.name) || `SIP ${i + 1}`,
    monthly: clampNum(x?.monthly, 0, 1e10),
    startYear: yearOrNull(x?.startYear, lo, hi) ?? lo,
    ratePct: clampNum(x?.ratePct, -50, 50, 12),
    stepUpPct: clampNum(x?.stepUpPct, 0, 50),
    stopAfterYears: yearOrNull(x?.stopAfterYears, 1, 60),
  }));

  return { version: 1, years, inflationPct, rates, startOverrides, order, withdrawal, oneOffs, sips };
}
