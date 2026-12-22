"use client";
// Wealth simulator tab: your own return per asset class, inflation, a yearly withdrawal,
// one-off expenses and future SIPs, simulated month by month for up to 40 years.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { saveSimulatorAction } from "@/app/actions";
import { classColor } from "@/lib/colors";
import { formatINRShort, formatPct } from "@/lib/finance/format";
import { realReturnPct, simulate, type SimOneOff, type SimSip } from "@/lib/finance/simulator";
import { SIM_HORIZONS, type SimConfig } from "@/lib/simulator-config";
import { ASSET_CLASSES, CLASS_LABEL, type AssetClass } from "@/lib/types";
import { SimChart } from "./charts";
import { Money } from "./display";
import { inputCls } from "./forms";
import { AmountInput } from "./plan-view";
import { toast } from "./toast";
import { Badge, btn, Card, cx } from "./ui";

// SIPs get their own hues so they never look like an asset class in the chart.
const SIP_COLORS = ["var(--sip-1)", "var(--sip-2)", "var(--sip-3)", "var(--sip-4)"];
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10));

/** A number box that lets you type freely ("-", "12.") and only commits valid numbers. */
function NumInput({ value, onChange, suffix, label, min, max, placeholder, className = "" }: { value: number | null; onChange: (n: number | null) => void; suffix?: string; label: string; min?: number; max?: number; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value === null ? "" : String(Number(value.toFixed(2))));
  }, [value, focused]);
  return (
    <div className={cx("relative", className)}>
      <input
        aria-label={label}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim();
          if (t === "") return onChange(null);
          let n = Number(t);
          if (!Number.isFinite(n)) return;
          if (min !== undefined) n = Math.max(min, n);
          if (max !== undefined) n = Math.min(max, n);
          onChange(n);
        }}
        className={cx(inputCls, "num !h-9 text-right", suffix ? "!pl-2.5 !pr-8" : "!px-2.5")}
      />
      {suffix && <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-faint">{suffix}</span>}
    </div>
  );
}

function YearSelect({ value, onChange, years, label, allowNone, noneLabel }: { value: number | null; onChange: (y: number | null) => void; years: number[]; label: string; allowNone?: boolean; noneLabel?: string }) {
  return (
    <div className="relative">
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        className={cx(inputCls, "num !h-9 appearance-none !pl-2.5 !pr-7 text-[14px]")}
      >
        {allowNone && <option value="">{noneLabel ?? "—"}</option>}
        {years.map((y) => (
          <option key={y} value={y}>{y}</option>
        ))}
      </select>
      <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
}

function Block({ title, desc, action, children }: { title: string; desc?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-[12px] border border-rule bg-surface p-4 md:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h3>
          {desc && <p className="mt-1 text-[12px] leading-relaxed text-muted">{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Simulator({
  config,
  setConfig,
  holdings,
  benchmarks,
  baseYear,
  dirty,
}: {
  config: SimConfig;
  setConfig: (c: SimConfig) => void;
  holdings: Record<AssetClass, number>;
  benchmarks: Record<AssetClass, number>;
  baseYear: number;
  dirty: boolean;
}) {
  const router = useRouter();
  const [saving, start] = useTransition();
  const [mode, setMode] = useState<"nominal" | "real">("nominal");
  const [showTable, setShowTable] = useState(false);
  const c = config;
  const set = (patch: Partial<SimConfig>) => setConfig({ ...c, ...patch });
  const yearOptions = Array.from({ length: c.years }, (_, i) => baseYear + 1 + i);
  const startOf = (k: AssetClass) => c.startOverrides[k] ?? holdings[k] ?? 0;

  const sim = useMemo(
    () =>
      simulate({
        baseYear,
        years: c.years,
        inflationPct: c.inflationPct,
        assets: ASSET_CLASSES.map((k) => ({ key: k, start: startOf(k), ratePct: c.rates[k] })),
        order: c.order,
        withdrawal: c.withdrawal,
        oneOffs: c.oneOffs,
        sips: c.sips,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [c, holdings, baseYear],
  );

  const real = mode === "real";
  const view = (v: number, deflator: number) => (real ? v / deflator : v);
  const startTotal = sim.startTotal;

  // Chart data and series (only things that ever hold money).
  const chartData = useMemo(() => {
    const first: Record<string, number> = { year: 0, calYear: baseYear, shortfall: 0 };
    for (const k of ASSET_CLASSES) first[k] = startOf(k);
    for (const s of c.sips) first[`sip:${s.id}`] = 0;
    return [
      first,
      ...sim.rows.map((r) => {
        const o: Record<string, number> = { year: r.year, calYear: r.calYear, shortfall: view(r.shortfall, r.deflator) };
        for (const k of ASSET_CLASSES) o[k] = view(r.byAsset[k] ?? 0, r.deflator);
        for (const s of c.sips) o[`sip:${s.id}`] = view(r.bySip[s.id] ?? 0, r.deflator);
        return o;
      }),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, real, c.sips]);
  const series: { key: string; label: string; color: string; sip?: boolean }[] = [
    ...ASSET_CLASSES.filter((k) => chartData.some((d) => (d[k] ?? 0) > 0.5)).map((k) => ({ key: k, label: CLASS_LABEL[k], color: classColor(k) })),
    ...c.sips
      .map((s, i) => ({ key: `sip:${s.id}`, label: s.name || `SIP ${i + 1}`, color: SIP_COLORS[i % SIP_COLORS.length], sip: true }))
      .filter((x) => chartData.some((d) => (d[x.key] ?? 0) > 0.5)),
  ];

  const checkpoints = c.years === 10 ? [3, 5, 10] : c.years === 20 ? [5, 10, 20] : c.years === 30 ? [10, 20, 30] : [10, 25, 40];
  const anyWithdrawal = c.withdrawal.yearly > 0 || c.oneOffs.some((o) => o.amount > 0);
  const lastRow = sim.rows[sim.rows.length - 1];

  const save = () =>
    start(async () => {
      const r = await saveSimulatorAction(c);
      if (r.ok) {
        toast("Simulator saved.");
        router.refresh();
      } else toast(r.error, { tone: "error" });
    });

  const updSip = (id: string, patch: Partial<SimSip>) => set({ sips: c.sips.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const updOne = (id: string, patch: Partial<SimOneOff>) => set({ oneOffs: c.oneOffs.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  const move = (i: number, d: -1 | 1) => {
    const o = [...c.order];
    const j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    set({ order: o });
  };
  const wYear1 = c.withdrawal.yearly;
  const wLast = c.withdrawal.yearly * Math.pow(1 + c.inflationPct / 100, c.years - 1);

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,470px)_minmax(0,1fr)] xl:gap-8">
      {/* ---------------- Inputs ---------------- */}
      <div className="space-y-4">
        <Block
          title="Starting point"
          desc="Filled in from what you hold today. Change any amount or return to try a scenario. Returns are your assumptions, not predictions."
          action={
            <button className={cx(btn.ghost, "-mr-2 -mt-1 h-8 shrink-0 px-2 text-[12px]")} onClick={() => set({ rates: { ...benchmarks } })} title="Copy the expected returns from the benchmarks (Projection tab) back in">
              <RotateCcw size={13} aria-hidden /> Reset rates
            </button>
          }
        >
          <div className="mb-4 grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">Inflation a year</div>
              <NumInput label="Inflation per year" value={c.inflationPct} onChange={(n) => set({ inflationPct: n ?? 0 })} suffix="%" min={0} max={20} />
            </div>
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">Simulate for</div>
              <div className="grid grid-cols-4 rounded-[9px] bg-surface-2 p-[3px]" role="radiogroup" aria-label="Years to simulate">
                {SIM_HORIZONS.map((y) => (
                  <button key={y} role="radio" aria-checked={c.years === y} onClick={() => set({ years: y })} className={cx("h-[30px] rounded-[7px] text-[13px] font-medium transition-colors", c.years === y ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:text-ink")}>
                    {y}y
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_120px_78px] items-center gap-x-2 gap-y-2.5 text-[13px]">
            <div className="text-[12px] text-muted">Asset</div>
            <div className="text-right text-[12px] text-muted">Today</div>
            <div className="text-right text-[12px] text-muted">Return</div>
            {ASSET_CLASSES.map((k) => {
              const overridden = c.startOverrides[k] !== null && c.startOverrides[k] !== (holdings[k] ?? 0);
              return (
                <div key={k} className="contents">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: classColor(k) }} aria-hidden />
                      <span className="truncate font-medium text-ink">{CLASS_LABEL[k]}</span>
                    </div>
                    <div className="mt-0.5 pl-[18px] text-[11px] text-muted">
                      {formatPct(realReturnPct(c.rates[k], c.inflationPct), { sign: true })} after inflation
                      {overridden && (
                        <button className="ml-1.5 text-accent hover:underline" onClick={() => set({ startOverrides: { ...c.startOverrides, [k]: null } })} title={`Use what you hold: ${formatINRShort(holdings[k] ?? 0)}`}>
                          use holdings
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="[&_input]:!h-9 [&_input]:!text-[14px]">
                    <AmountInput id={`sim-start-${k}`} value={startOf(k)} onChange={(n) => set({ startOverrides: { ...c.startOverrides, [k]: n } })} placeholder="0" />
                  </div>
                  <NumInput label={`${CLASS_LABEL[k]} return per year`} value={c.rates[k]} onChange={(n) => set({ rates: { ...c.rates, [k]: n ?? 0 } })} suffix="%" min={-50} max={50} />
                </div>
              );
            })}
          </div>
        </Block>

        <Block title="Withdrawals" desc="Living costs each year, in today's rupees. They rise with inflation.">
          <div className="grid grid-cols-[minmax(0,1fr)_96px_96px] items-end gap-2">
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">Per year</div>
              <AmountInput id="sim-w" value={c.withdrawal.yearly} onChange={(n) => set({ withdrawal: { ...c.withdrawal, yearly: n } })} placeholder="6L" />
            </div>
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">From</div>
              <YearSelect label="Withdrawals start in" value={c.withdrawal.startYear ?? yearOptions[0]} onChange={(y) => set({ withdrawal: { ...c.withdrawal, startYear: y } })} years={yearOptions} />
            </div>
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">Until</div>
              <YearSelect label="Withdrawals end in" value={c.withdrawal.endYear} onChange={(y) => set({ withdrawal: { ...c.withdrawal, endYear: y } })} years={yearOptions} allowNone noneLabel="End" />
            </div>
          </div>
          {wYear1 > 0 && (
            <p className="mt-2 text-[12px] text-muted">
              <span className="num">{formatINRShort(wYear1)}</span> this year becomes <span className="num">{formatINRShort(wLast)}</span> a year by {baseYear + c.years} at {formatPct(c.inflationPct, { decimals: 1 })} inflation.
            </p>
          )}

          <div className="mt-5 border-t border-rule pt-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[13px] font-medium">One-off expenses</div>
              <button className={cx(btn.ghost, "h-8 px-2 text-[13px]")} onClick={() => set({ oneOffs: [...c.oneOffs, { id: newId(), name: "", amount: 0, fromYear: yearOptions[0], toYear: yearOptions[0] }] })}>
                <Plus size={14} aria-hidden /> Add
              </button>
            </div>
            {c.oneOffs.length === 0 ? (
              <p className="text-[12px] text-muted">Like a renovation, a course fee or a car. Spread over several years if it&apos;s paid in phases.</p>
            ) : (
              <ul className="space-y-2.5">
                {c.oneOffs.map((o) => (
                  <li key={o.id} className="rounded-[10px] bg-surface-2/60 p-2.5">
                    <div className="flex gap-2">
                      <input aria-label="Expense name" value={o.name} onChange={(e) => updOne(o.id, { name: e.target.value.slice(0, 40) })} placeholder="Renovation" className={cx(inputCls, "!h-9 min-w-0 flex-1 !px-2.5 text-[14px]")} />
                      <button className={cx(btn.icon, "size-9 shrink-0")} aria-label={`Remove ${o.name || "expense"}`} onClick={() => set({ oneOffs: c.oneOffs.filter((x) => x.id !== o.id) })}><X size={15} /></button>
                    </div>
                    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_86px_86px] gap-2">
                      <div className="[&_input]:!h-9 [&_input]:!text-[14px]"><AmountInput id={`sim-o-${o.id}`} value={o.amount} onChange={(n) => updOne(o.id, { amount: n })} placeholder="20L" /></div>
                      <YearSelect label="From year" value={o.fromYear} onChange={(y) => updOne(o.id, { fromYear: y ?? yearOptions[0], toYear: Math.max(y ?? yearOptions[0], o.toYear) })} years={yearOptions} />
                      <YearSelect label="To year" value={o.toYear} onChange={(y) => updOne(o.id, { toYear: Math.max(y ?? o.fromYear, o.fromYear) })} years={yearOptions.filter((y) => y >= o.fromYear)} />
                    </div>
                    {o.toYear > o.fromYear && o.amount > 0 && (
                      <p className="mt-1.5 text-[11px] text-muted"><span className="num">{formatINRShort(o.amount / (o.toYear - o.fromYear + 1))}</span> a year (today&apos;s ₹) for {o.toYear - o.fromYear + 1} years</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-5 border-t border-rule pt-4">
            <div className="text-[13px] font-medium">Take money from, in this order</div>
            <p className="mt-0.5 text-[12px] text-muted">When one runs out, the next is used. SIP pots are used last.</p>
            <ol className="mt-2.5 space-y-1">
              {c.order.map((k, i) => (
                <li key={k} className="flex items-center gap-2 rounded-[8px] px-2 py-1.5 text-[13px] hover:bg-surface-2/60">
                  <span className="num w-4 text-right text-faint">{i + 1}</span>
                  <span className="size-2.5 rounded-[3px]" style={{ background: classColor(k) }} aria-hidden />
                  <span className="flex-1">{CLASS_LABEL[k]}</span>
                  <button className={cx(btn.icon, "!size-7")} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${CLASS_LABEL[k]} up`}><ArrowUp size={14} /></button>
                  <button className={cx(btn.icon, "!size-7")} disabled={i === c.order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${CLASS_LABEL[k]} down`}><ArrowDown size={14} /></button>
                </li>
              ))}
            </ol>
          </div>
        </Block>

        <Block
          title="Future SIPs"
          desc="New money you plan to invest each month, for example from a future salary. Each one grows at its own rate."
          action={
            <button className={cx(btn.ghost, "-mr-2 -mt-1 h-8 shrink-0 px-2 text-[13px]")} onClick={() => set({ sips: [...c.sips, { id: newId(), name: `SIP ${c.sips.length + 1}`, monthly: 0, startYear: yearOptions[0], ratePct: 12, stepUpPct: 0, stopAfterYears: null }] })}>
              <Plus size={14} aria-hidden /> Add SIP
            </button>
          }
        >
          {c.sips.length === 0 ? (
            <p className="text-[12px] text-muted">No SIPs yet. Add one to see how starting this year, next year or later changes the result.</p>
          ) : (
            <ul className="space-y-3">
              {c.sips.map((s, i) => (
                <li key={s.id} className="rounded-[10px] bg-surface-2/60 p-3">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: SIP_COLORS[i % SIP_COLORS.length] }} aria-hidden />
                    <input aria-label="SIP name" value={s.name} onChange={(e) => updSip(s.id, { name: e.target.value.slice(0, 40) })} className={cx(inputCls, "!h-9 min-w-0 flex-1 !px-2.5 text-[14px] font-medium")} />
                    <button className={cx(btn.icon, "size-9 shrink-0")} aria-label={`Remove ${s.name}`} onClick={() => set({ sips: c.sips.filter((x) => x.id !== s.id) })}><X size={15} /></button>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-2.5 sm:grid-cols-3">
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Monthly</span>
                      <span className="block [&_input]:!h-9 [&_input]:!text-[14px]"><AmountInput id={`sim-s-${s.id}`} value={s.monthly} onChange={(n) => updSip(s.id, { monthly: n })} placeholder="10k" /></span>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Starts</span>
                      <YearSelect label="SIP start year" value={s.startYear} onChange={(y) => updSip(s.id, { startYear: y ?? yearOptions[0] })} years={yearOptions} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Return</span>
                      <NumInput label="SIP return per year" value={s.ratePct} onChange={(n) => updSip(s.id, { ratePct: n ?? 0 })} suffix="%" min={-50} max={50} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Step-up a year</span>
                      <NumInput label="SIP yearly step-up" value={s.stepUpPct} onChange={(n) => updSip(s.id, { stepUpPct: n ?? 0 })} suffix="%" min={0} max={50} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Stop after</span>
                      <NumInput label="Stop SIP after years" value={s.stopAfterYears} onChange={(n) => updSip(s.id, { stopAfterYears: n && n > 0 ? Math.round(n) : null })} suffix="yrs" min={0} max={60} placeholder="never" />
                    </label>
                    <div className="flex flex-col justify-end pb-2 text-[11px] text-muted">
                      {formatPct(realReturnPct(s.ratePct, c.inflationPct), { sign: true })} after inflation
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Block>

        <div className="flex flex-wrap items-center gap-3 px-1">
          <button className={btn.primary} onClick={save} disabled={saving || !dirty}>
            {saving && <Loader2 size={14} className="spin" aria-hidden />} Save simulator
          </button>
          {dirty ? <span className="text-[13px] text-warn">Unsaved changes</span> : <span className="text-[13px] text-muted">Saved</span>}
        </div>
        <p className="px-1 text-[12px] leading-relaxed text-faint">
          Pre-tax and in rupees. Each asset grows at a steady rate. Real markets go up and down, so treat this as a way to compare scenarios, not a forecast.
        </p>
      </div>

      {/* Phones and tablets: results sit below the inputs, so keep the outcome in view while editing. */}
      <a
        href="#sim-results"
        className="fixed inset-x-3 bottom-[76px] z-30 flex items-center justify-between gap-3 rounded-[12px] border border-rule bg-surface/95 px-4 py-2.5 text-[13px] shadow-[var(--shadow-pop)] backdrop-blur md:bottom-4 md:left-auto md:right-6 md:w-[360px] xl:hidden"
      >
        <span className="min-w-0">
          <span className="text-muted">In {c.years} yrs </span>
          <span className="font-medium"><Money inr={lastRow ? (real ? lastRow.endReal : lastRow.end) : startTotal} as="INR" short /></span>
        </span>
        {sim.firstShortYear !== null ? (
          <span className="flex items-center gap-1 font-medium text-warn"><AlertTriangle size={13} aria-hidden /> Short in {sim.firstShortYear}</span>
        ) : anyWithdrawal ? (
          <span className="flex items-center gap-1 font-medium text-gain"><CheckCircle2 size={13} aria-hidden /> Lasts</span>
        ) : (
          <span className="text-muted">See results ↓</span>
        )}
      </a>

      {/* ---------------- Results ---------------- */}
      <div id="sim-results" className="space-y-4 self-start pb-16 xl:sticky xl:top-24 xl:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Where it gets you</h3>
          <div role="radiogroup" aria-label="Show values in" className="grid grid-cols-2 rounded-[9px] bg-surface-2 p-[3px]">
            {(["nominal", "real"] as const).map((m) => (
              <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cx("h-8 rounded-[7px] px-3 text-[13px] font-medium transition-colors", mode === m ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:text-ink")} title={m === "real" ? "What the money would buy in today's prices" : "Rupee amounts in that future year"}>
                {m === "nominal" ? "Future ₹" : "Today's ₹"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {checkpoints.map((y) => {
            const r = sim.at(y);
            return (
              <Card key={y} className="p-3.5 sm:p-4">
                <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
                  {y} yrs · {baseYear + y}
                </div>
                <div className="mt-1.5 text-[18px] font-medium tracking-[-0.02em] sm:text-[22px]">
                  <Money inr={real ? r.real : r.nominal} as="INR" short />
                </div>
                <div className="mt-0.5 text-[11px] text-muted">
                  {real ? "future " : "today's "}<Money inr={real ? r.nominal : r.real} as="INR" short />
                </div>
              </Card>
            );
          })}
        </div>

        {sim.firstShortYear !== null ? (
          <div role="status" className="flex items-start gap-2.5 rounded-[10px] border border-warn/30 bg-warn-soft px-4 py-3 text-[14px]">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden />
            <span>
              <span className="font-medium">Money runs short in {sim.firstShortYear}.</span>{" "}
              <span className="text-ink-2">
                <Money inr={sim.totalShortfall} as="INR" short /> of withdrawals can&apos;t be paid over {c.years} years. Try lower withdrawals, higher returns or a SIP.
              </span>
            </span>
          </div>
        ) : anyWithdrawal ? (
          <div role="status" className="flex items-center gap-2.5 rounded-[10px] border border-gain/25 bg-gain-soft px-4 py-3 text-[14px]">
            <CheckCircle2 size={16} className="shrink-0 text-gain" aria-hidden />
            <span><span className="font-medium">Money lasts all {c.years} years</span> <span className="text-ink-2">with every withdrawal paid.</span></span>
          </div>
        ) : (
          <div className="rounded-[10px] border border-rule px-4 py-3 text-[13px] text-muted">No withdrawals set: this is pure growth. Add yearly living costs or one-offs to test how long the money lasts.</div>
        )}

        <Card className="p-4 md:p-5">
          <SimChart data={chartData} series={series} shortYear={sim.firstShortYear} />
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-muted">
            {series.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-[12px] border border-rule bg-surface p-4 text-[13px] sm:grid-cols-4">
          <div>
            <div className="text-muted">Today</div>
            <div className="mt-1 text-[15px] font-medium"><Money inr={startTotal} as="INR" short /></div>
          </div>
          <div>
            <div className="text-muted">Withdrawn</div>
            <div className="mt-1 text-[15px] font-medium"><Money inr={sim.totalWithdrawn} as="INR" short /></div>
          </div>
          <div>
            <div className="text-muted">SIPs put in</div>
            <div className="mt-1 text-[15px] font-medium"><Money inr={sim.totalSip} as="INR" short /></div>
          </div>
          <div>
            <div className="text-muted">After {c.years} yrs</div>
            <div className="mt-1 text-[15px] font-medium">
              <Money inr={lastRow ? (real ? lastRow.endReal : lastRow.end) : startTotal} as="INR" short />
            </div>
          </div>
          <p className="col-span-2 text-[11px] text-faint sm:col-span-4">Withdrawn and SIP totals are in future rupees (what actually changes hands each year).</p>
        </div>

        <div>
          <button className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink" onClick={() => setShowTable((s) => !s)} aria-expanded={showTable}>
            <ChevronDown size={14} className={cx("transition-transform", showTable && "rotate-180")} aria-hidden /> Year by year
          </button>
          {showTable && (
            <div className="fade-up mt-3 max-h-[480px] overflow-auto rounded-[12px] border border-rule bg-surface">
              <table className="w-full min-w-[640px] text-[13px] [&_td]:whitespace-nowrap">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
                    <th>Year</th>
                    <th className="text-right">Start</th>
                    <th className="text-right">Growth</th>
                    <th className="text-right">SIPs in</th>
                    <th className="text-right">Withdrawn</th>
                    <th className="text-right">End</th>
                  </tr>
                </thead>
                <tbody>
                  {sim.rows.map((r) => {
                    const d = real ? r.deflator : 1;
                    const ds = real ? r.deflator / Math.pow(1 + c.inflationPct / 100, 1) : 1; // start-of-year price level
                    return (
                      <tr key={r.year} className={cx("border-b border-rule last:border-0 [&>td]:px-3 [&>td]:py-2", r.shortfall > 0.5 && "bg-warn-soft/60")}>
                        <td className="num">{r.calYear}</td>
                        <td className="text-right"><Money inr={r.start / ds} as="INR" short /></td>
                        <td className={cx("text-right", r.growth >= 0 ? "text-gain" : "text-loss")}><Money inr={r.growth / d} as="INR" short sign /></td>
                        <td className="text-right"><Money inr={r.sipIn / d} as="INR" short /></td>
                        <td className="text-right">
                          <Money inr={r.withdrawn / d} as="INR" short />
                          {r.shortfall > 0.5 && <Badge tone="warn" className="ml-1.5">short <Money inr={r.shortfall / d} as="INR" short /></Badge>}
                        </td>
                        <td className="text-right font-medium"><Money inr={r.end / d} as="INR" short /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
