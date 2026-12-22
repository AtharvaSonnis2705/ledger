"use client";
import { formatPct } from "@/lib/finance/format";
import { Delta, Money, PctDelta } from "./display";
import { cx } from "./ui";

/** The figures strip at the top of each holdings page. `ccy` fixes the currency for US pages. */
export function SummaryStrip({
  value,
  invested,
  day,
  xirr,
  benchmarkPct,
  ccy,
  nwPct,
  extra,
  undated = 0,
  costUnknown = 0,
}: {
  value: number;
  invested: number;
  day: number;
  xirr: number | null;
  benchmarkPct: number;
  ccy?: "INR" | "USD";
  nwPct?: number;
  extra?: { label: string; value: React.ReactNode };
  undated?: number;
  costUnknown?: number;
}) {
  const pnl = value - invested;
  const isUsd = ccy === "USD";
  const money = (v: number, o: { sign?: boolean; short?: boolean; className?: string } = {}) =>
    isUsd ? <Money usd={v} as="USD" {...o} /> : <Money inr={v} {...o} />;
  const items = [
    {
      label: "Current value",
      main: money(value, { className: "text-[26px] md:text-[30px] font-medium tracking-[-0.02em]" }),
      sub: nwPct !== undefined ? <span className="num">{formatPct(nwPct)} of net worth</span> : isUsd ? <>≈ <Money usd={value} as="INR" /></> : null,
    },
    {
      label: "Profit",
      main: <span className={cx(pnl >= 0 ? "text-gain" : "text-loss")}>{money(pnl, { sign: true, className: "text-[20px] font-medium" })}</span>,
      sub: (
        <>
          <PctDelta pct={invested > 0 ? (pnl / invested) * 100 : null} /> on {money(invested, { short: true })} invested
          {costUnknown > 0 && <span className="block text-[12px] text-muted">{costUnknown} holding{costUnknown === 1 ? "" : "s"} without a cost count from import</span>}
        </>
      ),
    },
    {
      label: "Today",
      main: isUsd ? <Delta usd={day} showPct={false} className="text-[20px] font-medium" size="md" /> : <Delta inr={day} showPct={false} className="text-[20px] font-medium" size="md" />,
      sub: <PctDelta pct={value - day > 0 ? (day / (value - day)) * 100 : null} decimals={2} />,
    },
    {
      label: "XIRR",
      main: <span className="num text-[20px] font-medium">{xirr === null ? "—" : formatPct(xirr * 100)}</span>,
      sub:
        xirr === null ? (
          <span>Needs dated purchases</span>
        ) : (
          <>
            <PctDelta pct={xirr * 100 - benchmarkPct} /> vs expected <span className="num">{formatPct(benchmarkPct, { decimals: 0 })}</span>
            {undated > 0 && <span className="block text-[12px] text-faint">Leaves out {undated} holding{undated === 1 ? "" : "s"} with no purchase date</span>}
          </>
        ),
    },
  ];
  if (extra) items.push({ label: extra.label, main: <span className="text-[20px] font-medium">{extra.value}</span>, sub: null });
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-7 md:grid-cols-4 md:gap-x-10">
      {items.map((it, i) => (
        <div key={it.label} className={cx("min-w-0", i === 0 && "col-span-2 md:col-span-1")}>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">{it.label}</div>
          <div className="mt-2 leading-tight">{it.main}</div>
          {it.sub && <div className="mt-1.5 text-[13px] text-muted">{it.sub}</div>}
        </div>
      ))}
    </div>
  );
}
