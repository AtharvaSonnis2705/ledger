// Currency, gold, allocation and projection maths.

export const TROY_OUNCE_GRAMS = 31.1034768;

/** Indian 24K price per 10 g from global spot, plus the India premium (import duty etc.). GST excluded. */
export function indiaGoldPer10g(usdPerOz: number, usdInr: number, premiumPct: number): number {
  return (usdPerOz * usdInr * 10 * (1 + premiumPct / 100)) / TROY_OUNCE_GRAMS;
}

export function usdPerGram(usdPerOz: number): number {
  return usdPerOz / TROY_OUNCE_GRAMS;
}

export function toINR(amount: number, ccy: "INR" | "USD", usdInr: number): number {
  return ccy === "INR" ? amount : amount * usdInr;
}

export function toUSD(amount: number, ccy: "INR" | "USD", usdInr: number): number {
  return ccy === "USD" ? amount : amount / usdInr;
}

export interface AllocationRow<K extends string = string> {
  key: K;
  value: number;
  pct: number; // 0..100
  targetPct: number | null;
  driftPct: number | null; // actual − target, percentage points
  toMove: number | null; // + add, − reduce, in the same currency as value
}

export function allocation<K extends string>(
  values: Record<K, number>,
  targets?: Partial<Record<K, number>>,
): { total: number; rows: AllocationRow<K>[] } {
  const keys = Object.keys(values) as K[];
  const total = keys.reduce((s, k) => s + values[k], 0);
  const rows = keys.map((key) => {
    const value = values[key];
    const pct = total > 0 ? (value / total) * 100 : 0;
    const t = targets?.[key];
    const targetPct = t === undefined ? null : t;
    return {
      key,
      value,
      pct,
      targetPct,
      driftPct: targetPct === null ? null : pct - targetPct,
      toMove: targetPct === null ? null : (targetPct / 100) * total - value,
    };
  });
  return { total, rows };
}

export interface ProjectionClass {
  key: string;
  current: number;
  ratePct: number;
  monthly: number;
}

export interface ProjectionPoint {
  year: number; // 0 = today
  total: number;
  byClass: Record<string, number>;
}

/** Month-by-month growth per asset class, sampled yearly. */
export function project(classes: ProjectionClass[], years: number): ProjectionPoint[] {
  const bal = Object.fromEntries(classes.map((c) => [c.key, c.current])) as Record<string, number>;
  const rates = Object.fromEntries(classes.map((c) => [c.key, Math.pow(1 + c.ratePct / 100, 1 / 12) - 1]));
  const points: ProjectionPoint[] = [{ year: 0, total: sum(bal), byClass: { ...bal } }];
  for (let m = 1; m <= years * 12; m++) {
    for (const c of classes) bal[c.key] = bal[c.key] * (1 + rates[c.key]) + c.monthly;
    if (m % 12 === 0) points.push({ year: m / 12, total: sum(bal), byClass: { ...bal } });
  }
  return points;
}

/** When (in years, to the month) a monthly projection first crosses `amount`. null if not within `maxYears`. */
export function crossingYears(classes: ProjectionClass[], amount: number, maxYears = 40): number | null {
  const bal = Object.fromEntries(classes.map((c) => [c.key, c.current])) as Record<string, number>;
  if (sum(bal) >= amount) return 0;
  const rates = Object.fromEntries(classes.map((c) => [c.key, Math.pow(1 + c.ratePct / 100, 1 / 12) - 1]));
  for (let m = 1; m <= maxYears * 12; m++) {
    for (const c of classes) bal[c.key] = bal[c.key] * (1 + rates[c.key]) + c.monthly;
    if (sum(bal) >= amount) return m / 12;
  }
  return null;
}

function sum(o: Record<string, number>): number {
  return Object.values(o).reduce((s, v) => s + v, 0);
}
