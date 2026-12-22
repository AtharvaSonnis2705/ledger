// Wealth simulator: month-by-month growth of each asset class and each SIP, with an
// inflation-linked yearly withdrawal and one-off expenses taken in a chosen order.
// Pure: no database or UI. Every input is sanitised, so blanks and zeros always work.

export interface SimAsset {
  key: string;
  start: number; // today's value
  ratePct: number; // expected yearly return
}

export interface SimSip {
  id: string;
  name: string;
  monthly: number; // amount in the first SIP year
  startYear: number; // calendar year the SIP begins
  ratePct: number;
  stepUpPct: number; // yearly increase in the monthly amount
  stopAfterYears: number | null; // null = runs to the end
}

export interface SimOneOff {
  id: string;
  name: string;
  amount: number; // total, in today's rupees
  fromYear: number; // calendar year
  toYear: number; // calendar year (inclusive); spread evenly from..to
}

export interface SimInput {
  baseYear: number; // the current calendar year; simulation year 1 is baseYear + 1
  years: number;
  inflationPct: number;
  assets: SimAsset[];
  order: string[]; // withdrawal order of asset keys; SIP pots are always drawn last
  withdrawal: { yearly: number; startYear: number | null; endYear: number | null }; // yearly in today's rupees
  oneOffs: SimOneOff[];
  sips: SimSip[];
}

export interface SimYear {
  year: number; // 1..years
  calYear: number;
  start: number;
  growth: number;
  sipIn: number;
  withdrawn: number; // what was actually paid out (living + one-offs)
  wanted: number; // what was asked for
  shortfall: number; // wanted − withdrawn
  end: number;
  deflator: number; // (1 + inflation)^year; divide by this for today's rupees
  endReal: number;
  byAsset: Record<string, number>;
  bySip: Record<string, number>;
}

export interface SimResult {
  rows: SimYear[];
  startTotal: number;
  totalWithdrawn: number;
  totalSip: number;
  totalShortfall: number;
  firstShortYear: number | null; // calendar year
  at: (year: number) => { nominal: number; real: number };
}

export const clampNum = (v: unknown, lo: number, hi: number, fallback = 0): number => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

const money = (v: unknown) => clampNum(v, 0, 1e13);
const rate = (v: unknown) => clampNum(v, -50, 50);
const monthly = (pct: number) => Math.pow(1 + pct / 100, 1 / 12) - 1;

/** Real (after-inflation) yearly return for a nominal rate. */
export function realReturnPct(ratePct: number, inflationPct: number): number {
  const r = rate(ratePct);
  const i = clampNum(inflationPct, 0, 20);
  return ((1 + r / 100) / (1 + i / 100) - 1) * 100;
}

export function simulate(input: SimInput): SimResult {
  const baseYear = Math.round(clampNum(input.baseYear, 1900, 3000, new Date().getFullYear()));
  const years = Math.round(clampNum(input.years, 1, 60, 30));
  const infl = clampNum(input.inflationPct, 0, 20) / 100;
  const assets = (input.assets ?? []).map((a) => ({ key: String(a.key), start: money(a.start), m: monthly(rate(a.ratePct)) }));
  const bal: Record<string, number> = Object.fromEntries(assets.map((a) => [a.key, a.start]));
  const known = new Set(assets.map((a) => a.key));
  // Withdrawal order: the given order first, then any asset it forgot.
  const order = [...(input.order ?? []).filter((k) => known.has(k)), ...assets.map((a) => a.key).filter((k) => !(input.order ?? []).includes(k))];

  const sips = (input.sips ?? []).map((s) => {
    const startYear = Math.round(clampNum(s.startYear, baseYear + 1, baseYear + years, baseYear + 1));
    const stop = s.stopAfterYears === null || s.stopAfterYears === undefined || !(Number(s.stopAfterYears) > 0) ? null : Math.round(clampNum(s.stopAfterYears, 1, 60));
    return { id: String(s.id), monthly: money(s.monthly), startT: startYear - baseYear, endT: stop === null ? Infinity : startYear - baseYear + stop - 1, m: monthly(rate(s.ratePct)), step: clampNum(s.stepUpPct, 0, 50) / 100 };
  });
  const pot: Record<string, number> = Object.fromEntries(sips.map((s) => [s.id, 0]));

  const w = input.withdrawal ?? { yearly: 0, startYear: null, endYear: null };
  const wYearly = money(w.yearly);
  const wStartT = w.startYear ? Math.max(1, Math.round(Number(w.startYear)) - baseYear) : 1;
  const wEndT = w.endYear ? Math.round(Number(w.endYear)) - baseYear : Infinity;

  const oneOffs = (input.oneOffs ?? []).map((o) => {
    const a = Math.round(clampNum(o.fromYear, baseYear + 1, baseYear + years, baseYear + 1)) - baseYear;
    const b = Math.round(clampNum(o.toYear, baseYear + 1, baseYear + years, a + baseYear)) - baseYear;
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    return { from, to, perYear: money(o.amount) / (to - from + 1) };
  });

  const total = () => Object.values(bal).reduce((s, v) => s + v, 0) + Object.values(pot).reduce((s, v) => s + v, 0);

  /** Takes `amount` in order: assets first, SIP pots last. Returns what could actually be paid. */
  const take = (amount: number): number => {
    let left = amount;
    for (const k of order) {
      if (left <= 0) break;
      const t = Math.min(bal[k], left);
      bal[k] -= t;
      left -= t;
    }
    for (const s of sips) {
      if (left <= 0) break;
      const t = Math.min(pot[s.id], left);
      pot[s.id] -= t;
      left -= t;
    }
    return amount - left;
  };

  const rows: SimYear[] = [];
  const startTotal = total();
  let totalWithdrawn = 0;
  let totalSip = 0;
  let totalShortfall = 0;
  let firstShortYear: number | null = null;

  for (let t = 1; t <= years; t++) {
    const start = total();
    const priceLevel = Math.pow(1 + infl, t - 1); // today's rupees → this year's rupees
    let growth = 0;
    let sipIn = 0;
    let wanted = 0;
    let paid = 0;

    // One-offs are paid at the start of each of their years.
    const oneOffNow = oneOffs.filter((o) => t >= o.from && t <= o.to).reduce((s, o) => s + o.perYear, 0) * priceLevel;
    if (oneOffNow > 0) {
      wanted += oneOffNow;
      paid += take(oneOffNow);
    }

    const living = t >= wStartT && t <= wEndT ? (wYearly * priceLevel) / 12 : 0;
    for (let m = 0; m < 12; m++) {
      for (const a of assets) {
        const g = bal[a.key] * a.m;
        bal[a.key] += g;
        growth += g;
      }
      for (const s of sips) {
        const g = pot[s.id] * s.m;
        pot[s.id] += g;
        growth += g;
        if (t >= s.startT && t <= s.endT && s.monthly > 0) {
          const c = s.monthly * Math.pow(1 + s.step, t - s.startT);
          pot[s.id] += c;
          sipIn += c;
        }
      }
      if (living > 0) {
        wanted += living;
        paid += take(living);
      }
    }

    const shortfall = Math.max(0, wanted - paid);
    if (shortfall > 0.5 && firstShortYear === null) firstShortYear = baseYear + t;
    totalWithdrawn += paid;
    totalSip += sipIn;
    totalShortfall += shortfall;
    const end = total();
    const deflator = Math.pow(1 + infl, t);
    rows.push({
      year: t,
      calYear: baseYear + t,
      start,
      growth,
      sipIn,
      withdrawn: paid,
      wanted,
      shortfall,
      end,
      deflator,
      endReal: end / deflator,
      byAsset: { ...bal },
      bySip: { ...pot },
    });
  }

  return {
    rows,
    startTotal,
    totalWithdrawn,
    totalSip,
    totalShortfall,
    firstShortYear,
    at: (year: number) => {
      const r = rows[Math.min(rows.length, Math.max(1, Math.round(year))) - 1];
      return r ? { nominal: r.end, real: r.endReal } : { nominal: startTotal, real: startTotal };
    },
  };
}
