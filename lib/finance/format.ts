// Number formatting. Rupees use Indian grouping (12,34,567); short forms use L / Cr.
// Dollars use international grouping; short forms use K / M.
// Negatives use a true minus sign (U+2212), never brackets.

const MINUS = "−";

function groupIndian(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${last3}`;
}

export function formatINR(value: number, opts: { decimals?: number; sign?: boolean } = {}): string {
  const { decimals = 0, sign = false } = opts;
  if (!isFinite(value)) return "—";
  const neg = value < 0 || Object.is(value, -0);
  const abs = Math.abs(value);
  const [i, f] = abs.toFixed(decimals).split(".");
  const isZero = Number(abs.toFixed(decimals)) === 0;
  const prefix = isZero ? "" : neg ? MINUS : sign ? "+" : "";
  return `${prefix}₹${groupIndian(i)}${f ? "." + f : ""}`;
}

export function formatINRShort(value: number, opts: { sign?: boolean } = {}): string {
  if (!isFinite(value)) return "—";
  const abs = Math.abs(value);
  const prefix = value < 0 ? MINUS : opts.sign && value > 0 ? "+" : "";
  if (abs >= 1e7) return `${prefix}₹${trim(abs / 1e7, 2)}Cr`;
  if (abs >= 1e5) return `${prefix}₹${trim(abs / 1e5, 2)}L`;
  if (abs >= 1e3) return `${prefix}₹${trim(abs / 1e3, 1)}K`;
  return `${prefix}₹${Math.round(abs)}`;
}

export function formatUSD(value: number, opts: { decimals?: number; sign?: boolean } = {}): string {
  const { decimals = 0, sign = false } = opts;
  if (!isFinite(value)) return "—";
  const abs = Math.abs(value);
  const isZero = Number(abs.toFixed(decimals)) === 0;
  const prefix = isZero ? "" : value < 0 ? MINUS : sign ? "+" : "";
  return `${prefix}$${abs.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export function formatUSDShort(value: number, opts: { sign?: boolean } = {}): string {
  if (!isFinite(value)) return "—";
  const abs = Math.abs(value);
  const prefix = value < 0 ? MINUS : opts.sign && value > 0 ? "+" : "";
  if (abs >= 1e6) return `${prefix}$${trim(abs / 1e6, 2)}M`;
  if (abs >= 1e3) return `${prefix}$${trim(abs / 1e3, 1)}K`;
  return `${prefix}$${Math.round(abs)}`;
}

export function formatPct(value: number | null | undefined, opts: { decimals?: number; sign?: boolean } = {}): string {
  if (value === null || value === undefined || !isFinite(value)) return "—";
  const { decimals = 1, sign = false } = opts;
  const r = Number(value.toFixed(decimals));
  const prefix = r < 0 ? MINUS : sign && r > 0 ? "+" : "";
  return `${prefix}${Math.abs(r).toFixed(decimals)}%`;
}

export function formatQty(q: number): string {
  if (Number.isInteger(q)) return q.toLocaleString("en-IN");
  return q.toLocaleString("en-IN", { maximumFractionDigits: 4 });
}

function trim(n: number, d: number): string {
  return Number(n.toFixed(d)).toString();
}

export type Ccy = "INR" | "USD";

export function formatMoney(value: number, ccy: Ccy, opts: { decimals?: number; sign?: boolean; short?: boolean } = {}): string {
  if (opts.short) return ccy === "INR" ? formatINRShort(value, opts) : formatUSDShort(value, opts);
  return ccy === "INR" ? formatINR(value, opts) : formatUSD(value, opts);
}
