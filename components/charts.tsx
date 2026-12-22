"use client";
import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { addDays, formatShortDate } from "@/lib/finance/dates";
import { formatPct } from "@/lib/finance/format";
import { useDisplay, useMoney, useNames } from "./display";
import { cx } from "./ui";
import { classColor } from "@/lib/colors";

const axisTick = { fill: "var(--faint)", fontSize: 11, fontFamily: "var(--font-sans-face)" };

function TooltipBox({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[8px] border border-rule bg-surface px-3 py-2 text-[12px] shadow-[var(--shadow-pop)]">{children}</div>;
}

export function TrendChart({ history, today }: { history: { date: string; value: number }[]; today: string }) {
  const [range, setRange] = useState<"1M" | "3M" | "1Y">("3M");
  const fmt = useMoney();
  const { hide } = useDisplay();
  const days = range === "1M" ? 30 : range === "3M" ? 91 : 365;
  const from = addDays(today, -days);
  const data = useMemo(() => history.filter((h) => h.date >= from), [history, from]);

  const first = data[0]?.value ?? 0;
  const last = data[data.length - 1]?.value ?? 0;
  const change = last - first;
  const changePct = first > 0 ? (change / first) * 100 : null;
  const up = change >= 0;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-[13px] text-muted">
          {data.length >= 2 ? (
            <>
              <span className={cx("amt num font-medium", up ? "text-gain" : "text-loss")}>{fmt({ inr: change, sign: true, short: true })}</span>{" "}
              <span className={cx("num", up ? "text-gain" : "text-loss")}>({formatPct(changePct, { sign: true })})</span> over {range === "1Y" ? "1 year" : range === "3M" ? "3 months" : "1 month"}
            </>
          ) : (
            "Liquid net worth trend"
          )}
        </div>
        <div role="radiogroup" aria-label="Trend range" className="flex rounded-[8px] bg-surface-2 p-[2px]">
          {(["1M", "3M", "1Y"] as const).map((r) => (
            <button
              key={r}
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={cx("h-7 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors", range === r ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:text-ink")}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      {data.length < 2 ? (
        <div className="grid h-[96px] place-items-center rounded-[10px] border border-dashed border-rule-strong text-[13px] text-muted md:h-[132px]">
          The trend line appears after a few days of prices.
        </div>
      ) : (
        <div className={cx("h-[96px] md:h-[132px]", hide && "amt")} aria-label={`Net worth trend, ${range}`} role="img">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.14} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="date" hide />
              <YAxis hide domain={["dataMin", "dataMax"]} />
              <Tooltip
                cursor={{ stroke: "var(--rule-strong)", strokeWidth: 1 }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <TooltipBox>
                      <div className="text-muted">{formatShortDate(payload[0].payload.date)}</div>
                      <div className="amt num mt-0.5 font-medium">{fmt({ inr: payload[0].payload.value })}</div>
                    </TooltipBox>
                  ) : null
                }
              />
              <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={1.75} fill="url(#trendFill)" isAnimationActive animationDuration={500} dot={false} activeDot={{ r: 3.5, strokeWidth: 0, fill: "var(--accent)" }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export function LadderChart({ data }: { data: { month: string; label: string; me: number; partner: number }[] }) {
  const names = useNames();
  const fmt = useMoney();
  const { hide } = useDisplay();
  return (
    <div className={cx("h-[200px] md:h-[220px]", hide && "amt")} role="img" aria-label="Money freeing up from FDs each month">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--rule)" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={12} />
          <YAxis tickLine={false} axisLine={false} tick={axisTick} width={52} tickFormatter={(v) => fmt({ inr: v, short: true })} />
          <Tooltip
            cursor={{ fill: "var(--surface-2)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as { label: string; me: number; partner: number };
              return (
                <TooltipBox>
                  <div className="font-medium">{p.label}</div>
                  {p.me > 0 && <div className="mt-1 flex justify-between gap-6"><span className="text-muted">{names.me}</span><span className="amt num">{fmt({ inr: p.me })}</span></div>}
                  {p.partner > 0 && <div className="flex justify-between gap-6"><span className="text-muted">{names.partner}</span><span className="amt num">{fmt({ inr: p.partner })}</span></div>}
                </TooltipBox>
              );
            }}
          />
          <Bar dataKey="me" stackId="a" fill="var(--chart-1)" radius={[0, 0, 0, 0]} isAnimationActive animationDuration={450} />
          <Bar dataKey="partner" stackId="a" fill="var(--chart-4)" radius={[3, 3, 0, 0]} isAnimationActive animationDuration={450} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function GrowthChart({ data, goal }: { data: { year: number; invested: number; total: number }[]; goal?: number }) {
  const fmt = useMoney();
  const { hide } = useDisplay();
  return (
    <div className={cx("h-[220px] md:h-[260px]", hide && "amt")} role="img" aria-label="Growth over time">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--rule)" />
          <XAxis dataKey="year" tickLine={false} axisLine={false} tick={axisTick} tickFormatter={(v) => (v === 0 ? "Now" : `${v}y`)} minTickGap={10} />
          <YAxis tickLine={false} axisLine={false} tick={axisTick} width={56} tickFormatter={(v) => fmt({ inr: v, short: true })} />
          <Tooltip
            cursor={{ stroke: "var(--rule-strong)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as { year: number; invested: number; total: number };
              return (
                <TooltipBox>
                  <div className="font-medium">{p.year === 0 ? "Today" : `Year ${p.year}`}</div>
                  <div className="mt-1 flex justify-between gap-6"><span className="text-muted">Value</span><span className="amt num">{fmt({ inr: p.total })}</span></div>
                  <div className="flex justify-between gap-6"><span className="text-muted">You put in</span><span className="amt num">{fmt({ inr: p.invested })}</span></div>
                  <div className="flex justify-between gap-6"><span className="text-muted">Growth</span><span className="amt num">{fmt({ inr: p.total - p.invested })}</span></div>
                </TooltipBox>
              );
            }}
          />
          {goal ? <ReferenceLine y={goal} stroke="var(--warn)" strokeDasharray="4 4" label={{ value: "Goal", position: "insideTopLeft", fill: "var(--warn)", fontSize: 11 }} /> : null}
          <Area type="monotone" dataKey="total" stroke="var(--accent)" strokeWidth={2} fill="var(--accent)" fillOpacity={0.12} isAnimationActive animationDuration={450} dot={false} />
          <Area type="monotone" dataKey="invested" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 3" fill="none" isAnimationActive animationDuration={450} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}


export function ProjectionChart({ data, keys, labels, milestones }: { data: Record<string, number>[]; keys: string[]; labels: Record<string, string>; milestones: { label: string; amountInr: number }[] }) {
  const fmt = useMoney();
  const { hide } = useDisplay();
  return (
    <div className={cx("h-[260px] md:h-[300px]", hide && "amt")} role="img" aria-label="15-year projection by asset class">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--rule)" />
          <XAxis dataKey="year" tickLine={false} axisLine={false} tick={axisTick} tickFormatter={(v) => (v === 0 ? "Now" : `${v}y`)} />
          <YAxis tickLine={false} axisLine={false} tick={axisTick} width={56} tickFormatter={(v) => fmt({ inr: v, short: true })} />
          <Tooltip
            cursor={{ stroke: "var(--rule-strong)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as Record<string, number>;
              const total = keys.reduce((s, k) => s + (p[k] ?? 0), 0);
              return (
                <TooltipBox>
                  <div className="font-medium">{p.year === 0 ? "Today" : `In ${p.year} year${p.year === 1 ? "" : "s"}`}</div>
                  <div className="mt-1 flex justify-between gap-6 font-medium"><span>Total</span><span className="amt num">{fmt({ inr: total })}</span></div>
                  {[...keys].reverse().map((k) =>
                    p[k] > 0 ? (
                      <div key={k} className="flex items-center justify-between gap-6">
                        <span className="flex items-center gap-1.5 text-muted"><span className="size-2 rounded-sm" style={{ background: classColor(k) }} />{labels[k]}</span>
                        <span className="amt num">{fmt({ inr: p[k], short: true })}</span>
                      </div>
                    ) : null,
                  )}
                </TooltipBox>
              );
            }}
          />
          {milestones.map((m) => (
            <ReferenceLine key={m.label} y={m.amountInr} stroke="var(--rule-strong)" strokeDasharray="3 4" label={{ value: m.label, position: "insideTopLeft", fill: "var(--muted)", fontSize: 11 }} />
          ))}
          {keys.map((k) => (
            <Area key={k} type="monotone" dataKey={k} stackId="1" stroke="var(--surface)" strokeWidth={1.5} fill={classColor(k)} fillOpacity={0.88} isAnimationActive animationDuration={450} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Wealth simulator: stacked growth per asset class and SIP, with the first short year marked. */
export function SimChart({
  data,
  series,
  shortYear,
}: {
  data: Record<string, number>[];
  series: { key: string; label: string; color: string; sip?: boolean }[];
  shortYear: number | null;
}) {
  const fmt = useMoney();
  const { hide } = useDisplay();
  return (
    <div className={cx("h-[260px] md:h-[320px]", hide && "amt")} role="img" aria-label="Simulated value of each asset and SIP over time">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--rule)" />
          <XAxis dataKey="calYear" tickLine={false} axisLine={false} tick={axisTick} minTickGap={18} />
          <YAxis tickLine={false} axisLine={false} tick={axisTick} width={58} tickFormatter={(v) => fmt({ inr: v, short: true, as: "INR" })} />
          <Tooltip
            cursor={{ stroke: "var(--rule-strong)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as Record<string, number>;
              const total = series.reduce((s, x) => s + (p[x.key] ?? 0), 0);
              return (
                <TooltipBox>
                  <div className="font-medium">{p.calYear}{p.year === 0 ? " · today" : ""}</div>
                  <div className="mt-1 flex justify-between gap-6 font-medium"><span>Total</span><span className="amt num">{fmt({ inr: total, as: "INR" })}</span></div>
                  {[...series].reverse().map((x) =>
                    (p[x.key] ?? 0) > 0.5 ? (
                      <div key={x.key} className="flex items-center justify-between gap-6">
                        <span className="flex items-center gap-1.5 text-muted"><span className="size-2 rounded-sm" style={{ background: x.color }} />{x.label}</span>
                        <span className="amt num">{fmt({ inr: p[x.key], short: true, as: "INR" })}</span>
                      </div>
                    ) : null,
                  )}
                  {(p.shortfall ?? 0) > 0.5 && <div className="mt-1 text-warn">Short by <span className="amt num">{fmt({ inr: p.shortfall, short: true, as: "INR" })}</span></div>}
                </TooltipBox>
              );
            }}
          />
          {shortYear !== null && (
            <ReferenceLine x={shortYear} stroke="var(--warn)" strokeDasharray="4 4" label={{ value: "Runs short", position: "insideTopRight", fill: "var(--warn)", fontSize: 11 }} />
          )}
          {series.map((x) => (
            <Area
              key={x.key}
              type="monotone"
              dataKey={x.key}
              stackId="1"
              stroke="var(--surface)"
              strokeWidth={1.25}
              fill={x.color}
              fillOpacity={x.sip ? 0.75 : 0.88}
              isAnimationActive
              animationDuration={400}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
