// Date helpers. All dates are ISO "YYYY-MM-DD" strings interpreted as UTC midnight,
// so day counts never drift with the machine's timezone or DST.

export type ISODate = string;

const DAY = 86_400_000;

export function toUTC(d: ISODate): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

export function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * DAY);
}

/** Adds calendar months, clamping to month end (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m, day] = d.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return fromUTC(Date.UTC(ny, nm, Math.min(day, last)));
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b;
}
export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b;
}

/** Today in India (IST), as ISO date. */
export function todayIST(now: Date = new Date()): ISODate {
  return fromUTC(now.getTime() + 5.5 * 3_600_000);
}

/** Indian financial year that contains the date, e.g. 2026-12-05 -> 2026 (FY 2026-27). */
export function fyStartYear(d: ISODate): number {
  const [y, m] = d.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}

export function fyRange(startYear: number): { start: ISODate; end: ISODate; label: string } {
  return {
    start: `${startYear}-04-01`,
    end: `${startYear + 1}-03-31`,
    label: `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`,
  };
}

export function formatDate(d: ISODate | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(toUTC(d));
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function formatShortDate(d: ISODate): string {
  const dt = new Date(toUTC(d));
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
}
