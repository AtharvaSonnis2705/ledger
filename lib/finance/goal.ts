// Goal / compounding calculator. Monthly contributions at month end, annual rate
// converted to an equivalent monthly rate: i = (1 + r)^(1/12) - 1.
//   FV = PV·(1+i)^n + PMT·((1+i)^n − 1)/i
// Give any four of {pv, pmt, ratePct, years, goal} and solve the fifth.

export type GoalField = "pv" | "pmt" | "ratePct" | "years" | "goal";

export interface GoalInputs {
  pv: number;
  pmt: number;
  ratePct: number;
  years: number;
  goal: number;
}

export type GoalResult =
  | { ok: true; field: GoalField; value: number }
  | { ok: false; field: GoalField; reason: string };

function monthlyRate(ratePct: number): number {
  return Math.pow(1 + ratePct / 100, 1 / 12) - 1;
}

export function futureValue(pv: number, pmt: number, ratePct: number, years: number): number {
  const n = years * 12;
  const i = monthlyRate(ratePct);
  if (i === 0) return pv + pmt * n;
  const g = Math.pow(1 + i, n);
  return pv * g + (pmt * (g - 1)) / i;
}

export function solveGoal(field: GoalField, x: GoalInputs): GoalResult {
  const { pv, pmt, ratePct, years, goal } = x;
  const negatives = (Object.entries(x) as [GoalField, number][]).filter(([k, v]) => k !== field && v < 0);
  if (negatives.length) return { ok: false, field, reason: "Values can't be negative." };

  switch (field) {
    case "goal":
      return { ok: true, field, value: futureValue(pv, pmt, ratePct, years) };

    case "pmt": {
      const n = years * 12;
      if (n <= 0) return { ok: false, field, reason: "Add a time period." };
      const i = monthlyRate(ratePct);
      const grown = futureValue(pv, 0, ratePct, years);
      if (grown >= goal) return { ok: true, field, value: 0 };
      const factor = i === 0 ? n : (Math.pow(1 + i, n) - 1) / i;
      return { ok: true, field, value: (goal - grown) / factor };
    }

    case "pv": {
      const n = years * 12;
      const i = monthlyRate(ratePct);
      const fromPmt = futureValue(0, pmt, ratePct, years);
      if (fromPmt >= goal) return { ok: true, field, value: 0 };
      return { ok: true, field, value: (goal - fromPmt) / Math.pow(1 + i, n) };
    }

    case "years": {
      if (pv >= goal) return { ok: true, field, value: 0 };
      if (pv === 0 && pmt === 0) return { ok: false, field, reason: "Never at these numbers. Add a starting amount or a monthly amount." };
      const i = monthlyRate(ratePct);
      let months: number;
      if (i === 0) {
        if (pmt === 0) return { ok: false, field, reason: "Never at these numbers. With 0% return and nothing added, money doesn't grow." };
        months = (goal - pv) / pmt;
      } else {
        // (1+i)^n = (goal·i + pmt) / (pv·i + pmt)
        const ratio = (goal * i + pmt) / (pv * i + pmt);
        months = Math.log(ratio) / Math.log(1 + i);
      }
      if (!isFinite(months) || months < 0) return { ok: false, field, reason: "Never at these numbers." };
      if (months > 100 * 12) return { ok: false, field, reason: "More than 100 years at these numbers." };
      return { ok: true, field, value: months / 12 };
    }

    case "ratePct": {
      if (years <= 0) return { ok: false, field, reason: "Add a time period." };
      const zero = futureValue(pv, pmt, 0, years);
      if (zero >= goal) return { ok: true, field, value: 0 };
      let lo = 0;
      let hi = 100;
      if (futureValue(pv, pmt, hi, years) < goal) return { ok: false, field, reason: "Needs more than 100% a year. Not realistic." };
      for (let k = 0; k < 200; k++) {
        const mid = (lo + hi) / 2;
        if (futureValue(pv, pmt, mid, years) < goal) lo = mid;
        else hi = mid;
      }
      return { ok: true, field, value: (lo + hi) / 2 };
    }
  }
}

export interface YearRow {
  year: number;
  start: number;
  added: number;
  growth: number;
  end: number;
}

export function yearByYear(pv: number, pmt: number, ratePct: number, years: number): YearRow[] {
  const rows: YearRow[] = [];
  const whole = Math.min(100, Math.ceil(years));
  let bal = pv;
  for (let y = 1; y <= whole; y++) {
    const fraction = Math.min(1, years - (y - 1));
    const end = futureValue(bal, pmt, ratePct, fraction);
    const added = pmt * 12 * fraction;
    rows.push({ year: y, start: bal, added, growth: end - bal - added, end });
    bal = end;
  }
  return rows;
}

export function formatYears(years: number): string {
  const totalMonths = Math.round(years * 12);
  const y = Math.floor(totalMonths / 12);
  const m = totalMonths % 12;
  if (y === 0) return `${m} month${m === 1 ? "" : "s"}`;
  if (m === 0) return `${y} year${y === 1 ? "" : "s"}`;
  return `${y} yr ${m} mo`;
}
