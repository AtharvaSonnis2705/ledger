"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { ChevronDown, Loader2, Plus, X } from "lucide-react";
import { deleteRowAction, saveMilestoneAction, savePlanAction } from "@/app/actions";
import { formatYears, futureValue, solveGoal, yearByYear, type GoalField } from "@/lib/finance/goal";
import { formatINR, formatINRShort, formatPct } from "@/lib/finance/format";
import { crossingYears, project } from "@/lib/finance/market";
import { classColor } from "@/lib/colors";
import { CLASS_LABEL, type AssetClass, type Milestone, type PlanRow } from "@/lib/types";
import { GrowthChart, ProjectionChart } from "./charts";
import { Simulator } from "./simulator";
import type { SimConfig } from "@/lib/simulator-config";
import { Money, useDisplay } from "./display";
import { inputCls } from "./forms";
import { toast } from "./toast";
import { Badge, btn, Card, cx } from "./ui";

/** Accepts 1,00,000 · 100000 · 1L · 2.5 lakh · 1cr · 50k */
export function parseAmount(s: string): number {
  const t = s.trim().toLowerCase().replace(/[₹,\s]/g, "");
  const m = t.match(/^(\d*\.?\d+)(k|l|lac|lakh|lakhs|cr|crore|crores)?$/);
  if (!m) return NaN;
  const n = Number(m[1]);
  const mult = !m[2] ? 1 : m[2] === "k" ? 1e3 : m[2].startsWith("c") ? 1e7 : 1e5;
  return n * mult;
}

export function AmountInput({ id, value, onChange, disabled, placeholder }: { id: string; value: number; onChange: (n: number) => void; disabled?: boolean; placeholder?: string }) {
  const [text, setText] = useState(value ? formatINR(value).replace("₹", "") : "");
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : value ? formatINR(value).replace("₹", "") : "";
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] text-faint">₹</span>
      <input
        id={id}
        inputMode="decimal"
        disabled={disabled}
        value={disabled ? "" : shown}
        placeholder={placeholder}
        onFocus={() => {
          setFocused(true);
          setText(value ? String(Math.round(value)) : "");
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseAmount(e.target.value);
          if (!isNaN(n)) onChange(n);
          else if (e.target.value.trim() === "") onChange(0);
        }}
        className={cx(inputCls, "num pl-8 disabled:border-dashed disabled:bg-surface-2/60")}
      />
    </div>
  );
}

const FIELDS: { key: GoalField; label: string; hint: string }[] = [
  { key: "pv", label: "Starting amount", hint: "What you have now" },
  { key: "pmt", label: "Add every month", hint: "SIP / monthly saving" },
  { key: "ratePct", label: "Return a year", hint: "Expected, in %" },
  { key: "years", label: "Years", hint: "How long" },
  { key: "goal", label: "Goal", hint: "Target amount" },
];

function GoalCalculator({ netWorth, defaultRate }: { netWorth: number; defaultRate: number }) {
  const [solve, setSolve] = useState<GoalField>("years");
  const [v, setV] = useState({ pv: Math.round(netWorth / 1000) * 1000, pmt: 20000, ratePct: Number(defaultRate.toFixed(1)), years: 10, goal: 1e7 });
  const [showTable, setShowTable] = useState(false);
  const r = solveGoal(solve, v);
  const solved = { ...v, ...(r.ok ? { [solve]: r.value } : {}) };
  const years = solved.years;
  const canChart = r.ok && years > 0 && years <= 60;
  const rows = canChart ? yearByYear(solved.pv, solved.pmt, solved.ratePct, years) : [];
  const chart = canChart ? [{ year: 0, invested: solved.pv, total: solved.pv }, ...rows.map((x) => ({ year: Math.round(x.year * 10) / 10, invested: solved.pv + solved.pmt * 12 * Math.min(x.year, years), total: x.end }))] : [];

  const resultText = !r.ok
    ? r.reason
    : solve === "years"
      ? r.value === 0
        ? "You're already there."
        : formatYears(r.value)
      : solve === "ratePct"
        ? `${formatPct(r.value, { decimals: 1 })} a year`
        : solve === "pmt"
          ? `${formatINR(r.value)} a month`
          : formatINR(r.value);

  const sentence = r.ok
    ? solve === "years"
      ? `Starting with ${formatINRShort(solved.pv)} and adding ${formatINRShort(solved.pmt)} a month at ${formatPct(solved.ratePct)}, you reach ${formatINRShort(solved.goal)}${r.value > 0 ? ` by ${new Date().getFullYear() + Math.ceil(r.value)}` : ""}.`
      : solve === "goal"
        ? `In ${formatYears(solved.years)}, ${formatINRShort(solved.pv + solved.pmt * 12 * solved.years)} put in grows to ${formatINRShort(r.value)}.`
        : solve === "pmt"
          ? `To reach ${formatINRShort(solved.goal)} in ${formatYears(solved.years)} at ${formatPct(solved.ratePct)}, add this every month.`
          : solve === "pv"
            ? `Lump sum needed today to reach ${formatINRShort(solved.goal)} in ${formatYears(solved.years)}.`
            : `The yearly return you'd need to reach ${formatINRShort(solved.goal)} in ${formatYears(solved.years)}.`
    : "";

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,380px)_1fr] lg:gap-10">
      <div>
        <fieldset>
          <legend className="mb-4 text-[13px] text-muted">Fill in four. Pick the one to work out.</legend>
          <div className="space-y-3">
            {FIELDS.map((f) => {
              const active = solve === f.key;
              return (
                <div key={f.key} className={cx("rounded-[11px] border p-3 transition-colors duration-150", active ? "border-accent bg-accent-soft/50" : "border-rule bg-surface")}>
                  <div className="mb-2 flex items-center justify-between">
                    <label htmlFor={`g-${f.key}`} className="text-[13px] font-medium text-ink-2">
                      {f.label} <span className="font-normal text-faint">· {f.hint}</span>
                    </label>
                    <label className={cx("inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium transition-colors", active ? "text-accent" : "text-muted hover:text-ink")}>
                      <input type="radio" name="solve" checked={active} onChange={() => setSolve(f.key)} className="size-3.5 accent-[var(--accent)]" />
                      Solve
                    </label>
                  </div>
                  {active ? (
                    <div className="flex h-11 items-center rounded-[9px] border border-dashed border-accent/40 px-3.5 text-[15px] font-medium text-accent" aria-live="polite">
                      {r.ok ? (f.key === "years" ? formatYears(r.value) : f.key === "ratePct" ? formatPct(r.value) : formatINR(r.value)) : "—"}
                    </div>
                  ) : f.key === "ratePct" || f.key === "years" ? (
                    <div className="relative">
                      <input
                        id={`g-${f.key}`}
                        inputMode="decimal"
                        value={Number.isFinite(v[f.key]) ? v[f.key] : ""}
                        onChange={(e) => setV((s) => ({ ...s, [f.key]: e.target.value === "" ? 0 : Number(e.target.value) }))}
                        className={cx(inputCls, "num pr-14")}
                      />
                      <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-faint">{f.key === "ratePct" ? "% / yr" : "years"}</span>
                    </div>
                  ) : (
                    <AmountInput id={`g-${f.key}`} value={v[f.key]} onChange={(n) => setV((s) => ({ ...s, [f.key]: n }))} placeholder={f.key === "goal" ? "1 crore = 1cr" : ""} />
                  )}
                  {f.key === "pv" && !active && (
                    <button type="button" onClick={() => setV((s) => ({ ...s, pv: Math.round(netWorth) }))} className="mt-2 text-[12px] font-medium text-accent hover:underline">
                      Use my net worth ({formatINRShort(netWorth)})
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
        <p className="mt-3 text-[12px] text-faint">Tip: type 50L, 1.5cr or 20k.</p>
      </div>

      <div>
        <Card className="p-6 md:p-7">
          <div className="text-[13px] text-muted">{FIELDS.find((f) => f.key === solve)!.label}</div>
          <div className={cx("amt mt-2 text-[34px] font-medium leading-tight tracking-[-0.025em] md:text-[40px]", !r.ok && "text-[20px] text-warn md:text-[22px]")} aria-live="polite">
            {resultText}
          </div>
          {sentence && <p className="mt-3 max-w-xl text-[14px] leading-relaxed text-ink-2">{sentence}</p>}
          {canChart && (
            <div className="mt-6">
              <GrowthChart data={chart} goal={solved.goal} />
              <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-muted">
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-accent/60" />Value</span>
                <span className="flex items-center gap-1.5"><span className="w-3 border-t-[1.5px] border-dashed border-muted" />Money put in</span>
                <span className="flex items-center gap-1.5"><span className="h-px w-3 border-t border-dashed border-warn" />Goal</span>
              </div>
            </div>
          )}
        </Card>
        {canChart && (
          <div className="mt-4">
            <button className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink" onClick={() => setShowTable((s) => !s)} aria-expanded={showTable}>
              <ChevronDown size={14} className={cx("transition-transform", showTable && "rotate-180")} aria-hidden /> Year by year
            </button>
            {showTable && (
              <div className="fade-up mt-3 overflow-x-auto rounded-[12px] border border-rule bg-surface">
                <table className="w-full min-w-[480px] text-[13px]">
                  <thead>
                    <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                      <th>Year</th>
                      <th className="text-right">Start</th>
                      <th className="text-right">Added</th>
                      <th className="text-right">Growth</th>
                      <th className="text-right">End</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.year} className={cx("border-b border-rule last:border-0 [&>td]:px-4 [&>td]:py-2.5", x.end >= solved.goal && rows.find((y) => y.end >= solved.goal)?.year === x.year && "bg-accent-soft/50")}>
                        <td className="num">{x.year}</td>
                        <td className="text-right"><Money inr={x.start} as="INR" short /></td>
                        <td className="text-right"><Money inr={x.added} as="INR" short /></td>
                        <td className="text-right text-gain"><Money inr={x.growth} as="INR" short /></td>
                        <td className="text-right font-medium"><Money inr={x.end} as="INR" short /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Projection({ plan, setPlan, values, milestones, onSave, saving, dirty }: { plan: PlanRow[]; setPlan: (p: PlanRow[]) => void; values: Record<AssetClass, number>; milestones: Milestone[]; onSave: () => void; saving: boolean; dirty: boolean }) {
  const router = useRouter();
  const { usdInr } = useDisplay();
  const [mLabel, setMLabel] = useState("");
  const [mAmount, setMAmount] = useState(0);
  const [, start] = useTransition();
  const classes = plan.map((p) => ({ key: p.assetClass, current: values[p.assetClass] ?? 0, ratePct: p.benchmarkRatePct, monthly: p.monthly }));
  const points = useMemo(() => project(classes, 15), [classes]);
  const keys = plan.filter((p) => (values[p.assetClass] ?? 0) > 0 || p.monthly > 0).map((p) => p.assetClass);
  const data = points.map((pt) => ({ year: pt.year, ...pt.byClass }));
  const monthlyTotal = plan.reduce((s, p) => s + p.monthly, 0);
  const thisYear = new Date().getFullYear();
  const set = (k: AssetClass, field: "benchmarkRatePct" | "monthly", val: number) => setPlan(plan.map((p) => (p.assetClass === k ? { ...p, [field]: val } : p)));

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {[5, 10, 15].map((y) => (
          <Card key={y} className="p-3.5 sm:p-5">
            <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted sm:text-[12px]">
              {y} yrs<span className="hidden sm:inline"> · {thisYear + y}</span>
            </div>
            <div className="mt-1.5 text-[18px] font-medium tracking-[-0.02em] sm:mt-2 sm:text-[24px]"><Money inr={points[y].total} short /></div>
            <div className="mt-1 hidden text-[12px] text-muted sm:block">≈ ${Math.round(points[y].total / usdInr / 1000).toLocaleString("en-US")}K at today&apos;s rate</div>
            <div className="mt-0.5 text-[11px] text-muted sm:hidden">{thisYear + y}</div>
          </Card>
        ))}
      </div>

      <Card className="mt-6 p-4 md:p-6">
        <ProjectionChart data={data} keys={keys} labels={CLASS_LABEL} milestones={milestones} />
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-muted">
          {keys.map((k) => (
            <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: classColor(k) }} />{CLASS_LABEL[k]}</span>
          ))}
        </div>
      </Card>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:gap-8">
        <section>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Assumptions</h3>
          <p className="mt-1 text-[13px] text-muted">Expected return per asset and what you plan to add each month. The same returns are used as benchmarks for your XIRR.</p>
          <div className="mt-4 overflow-hidden rounded-[12px] border border-rule bg-surface">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                  <th>Asset</th>
                  <th className="hidden text-right sm:table-cell">Now</th>
                  <th className="text-right">Return %</th>
                  <th className="text-right">Monthly ₹</th>
                </tr>
              </thead>
              <tbody>
                {plan.map((p) => (
                  <tr key={p.assetClass} className="border-b border-rule last:border-0 [&>td]:px-3 [&>td]:py-2.5 sm:[&>td]:px-4">
                    <td>
                      <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-[3px]" style={{ background: classColor(p.assetClass) }} />{CLASS_LABEL[p.assetClass]}</span>
                    </td>
                    <td className="hidden text-right text-muted sm:table-cell"><Money inr={values[p.assetClass] ?? 0} as="INR" short /></td>
                    <td className="text-right">
                      <input aria-label={`${CLASS_LABEL[p.assetClass]} expected return`} inputMode="decimal" value={p.benchmarkRatePct} onChange={(e) => set(p.assetClass, "benchmarkRatePct", Number(e.target.value) || 0)} className={cx(inputCls, "num !h-9 !w-[64px] !px-2.5 text-right sm:!w-[84px]")} />
                    </td>
                    <td className="text-right">
                      <input aria-label={`${CLASS_LABEL[p.assetClass]} monthly amount`} inputMode="decimal" value={p.monthly || ""} placeholder="0" onChange={(e) => set(p.assetClass, "monthly", parseAmount(e.target.value || "0") || 0)} className={cx(inputCls, "num !h-9 !w-[96px] !px-2.5 text-right sm:!w-[120px]")} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-rule-strong bg-surface-2/50 [&>td]:px-4 [&>td]:py-3">
                  <td className="font-medium">Total</td>
                  <td className="hidden text-right sm:table-cell"><Money inr={Object.values(values).reduce((s, x) => s + x, 0)} as="INR" short /></td>
                  <td />
                  <td className="text-right font-medium"><Money inr={monthlyTotal} as="INR" /> / mo</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button className={btn.primary} onClick={onSave} disabled={saving || !dirty}>
              {saving && <Loader2 size={14} className="spin" aria-hidden />}
              Save assumptions
            </button>
            {dirty && <span className="text-[13px] text-warn">Unsaved changes</span>}
          </div>
        </section>

        <section>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Milestones</h3>
          <p className="mt-1 text-[13px] text-muted">When the family crosses each one at these assumptions.</p>
          <Card className="mt-4 divide-y divide-rule">
            {milestones.map((ms) => {
              const y = crossingYears(classes, ms.amountInr, 60);
              return (
                <div key={ms.id} className="group flex items-center gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{ms.label}</div>
                    <div className="text-[12px] text-muted"><Money inr={ms.amountInr} as="INR" /></div>
                  </div>
                  <div className="text-right text-[14px]">
                    {y === null ? <span className="text-muted">Not within 60 years</span> : y === 0 ? <Badge tone="gain">Reached</Badge> : <><span className="font-medium">{formatYears(y)}</span><div className="num text-[12px] text-muted">around {thisYear + Math.ceil(y)}</div></>}
                  </div>
                  <button
                    className="grid size-7 place-items-center rounded-md text-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-ink focus:opacity-100 group-hover:opacity-100"
                    aria-label={`Delete milestone ${ms.label}`}
                    onClick={() => start(async () => { const res = await deleteRowAction("milestones", ms.id); if (res.ok) router.refresh(); })}
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
            <form
              className="flex items-center gap-2 px-4 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!(mAmount > 0)) return toast("Add an amount like 2cr.", { tone: "error" });
                start(async () => {
                  const res = await saveMilestoneAction(mLabel || formatINRShort(mAmount), mAmount);
                  if (res.ok) { setMLabel(""); setMAmount(0); router.refresh(); } else toast(res.error, { tone: "error" });
                });
              }}
            >
              <input value={mLabel} onChange={(e) => setMLabel(e.target.value)} placeholder="Name (optional)" aria-label="Milestone name" className={cx(inputCls, "!h-9 min-w-0 flex-1 text-[14px]")} />
              <div className="w-[120px]"><AmountInput id="ms-amt" value={mAmount} onChange={setMAmount} placeholder="2cr" /></div>
              <button className={cx(btn.secondary, "h-9 shrink-0")} aria-label="Add milestone"><Plus size={15} /></button>
            </form>
          </Card>
        </section>
      </div>
    </div>
  );
}

function Targets({ plan, setPlan, values, onSave, saving, dirty }: { plan: PlanRow[]; setPlan: (p: PlanRow[]) => void; values: Record<AssetClass, number>; onSave: () => void; saving: boolean; dirty: boolean }) {
  const total = Object.values(values).reduce((s, v) => s + v, 0);
  const sumTargets = plan.reduce((s, p) => s + p.targetPct, 0);
  const ok = Math.abs(sumTargets - 100) < 0.01;
  return (
    <div>
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="overflow-x-auto rounded-[12px] border border-rule bg-surface">
          <table className="w-full min-w-[620px] text-[14px]">
            <thead>
              <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                <th>Asset</th>
                <th className="text-right">Value</th>
                <th>Now vs target</th>
                <th className="w-[110px] text-right">Target %</th>
                <th className="text-right">To reach target</th>
              </tr>
            </thead>
            <tbody>
              {plan.map((p) => {
                const val = values[p.assetClass] ?? 0;
                const pct = total > 0 ? (val / total) * 100 : 0;
                const toMove = (p.targetPct / 100) * total - val;
                return (
                  <tr key={p.assetClass} className="border-b border-rule last:border-0 [&>td]:px-4 [&>td]:py-3">
                    <td><span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-[3px]" style={{ background: classColor(p.assetClass) }} />{CLASS_LABEL[p.assetClass]}</span></td>
                    <td className="text-right"><Money inr={val} short /></td>
                    <td>
                      <div className="relative h-2 w-full min-w-[120px] rounded-full bg-surface-2" aria-label={`Now ${formatPct(pct)}, target ${formatPct(p.targetPct)}`} role="img">
                        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.min(100, pct)}%`, background: classColor(p.assetClass) }} />
                        <div className="absolute -top-1 h-4 w-[2px] rounded bg-ink" style={{ left: `calc(${Math.min(100, p.targetPct)}% - 1px)` }} aria-hidden />
                      </div>
                      <div className="num mt-1 text-[12px] text-muted">{formatPct(pct)} now</div>
                    </td>
                    <td className="text-right">
                      <input aria-label={`${CLASS_LABEL[p.assetClass]} target percent`} inputMode="decimal" value={p.targetPct} onChange={(e) => setPlan(plan.map((x) => (x.assetClass === p.assetClass ? { ...x, targetPct: Number(e.target.value) || 0 } : x)))} className={cx(inputCls, "num !h-9 w-[80px] text-right")} />
                    </td>
                    <td className="text-right text-[13px]">
                      {Math.abs(toMove) < 1000 ? <span className="text-muted">On target</span> : <span className={toMove > 0 ? "text-ink-2" : "text-warn"}>{toMove > 0 ? "Add " : "Reduce "}<Money inr={Math.abs(toMove)} short /></span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-rule-strong bg-surface-2/50 [&>td]:px-4 [&>td]:py-3">
                <td className="font-medium">Total</td>
                <td className="text-right font-medium"><Money inr={total} short /></td>
                <td />
                <td className={cx("num text-right font-medium", ok ? "text-ink" : "text-loss")}>{formatPct(sumTargets, { decimals: sumTargets % 1 ? 1 : 0 })}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <Card className="h-fit p-5">
          <p className="text-[14px] leading-relaxed text-ink-2">One target for the whole family. Liquid money only, so property isn&apos;t included.</p>
          <p className="mt-3 text-[13px] text-muted">“To reach target” is how much to add to or take from each asset to match the targets at today&apos;s total.</p>
          {!ok && <p role="alert" className="mt-4 rounded-[9px] bg-loss-soft px-3 py-2 text-[13px] text-loss">Targets add up to {formatPct(sumTargets)}. Make them 100%.</p>}
          <button className={cx(btn.primary, "mt-5 w-full")} onClick={onSave} disabled={saving || !dirty || !ok}>
            {saving && <Loader2 size={14} className="spin" aria-hidden />}
            Save targets
          </button>
        </Card>
      </div>
    </div>
  );
}

export function PlanView({
  initialTab,
  plan: initialPlan,
  values,
  netWorth,
  milestones,
  blended,
  sim: initialSim,
  baseYear,
}: {
  initialTab: "goal" | "projection" | "targets" | "simulator";
  plan: PlanRow[];
  values: Record<AssetClass, number>;
  netWorth: number;
  milestones: Milestone[];
  blended: number;
  sim: SimConfig;
  baseYear: number;
}) {
  const [tab, setTab] = useState(initialTab);
  const [plan, setPlan] = useState(initialPlan);
  // The simulator's working copy lives here so switching tabs doesn't lose unsaved edits.
  const [sim, setSim] = useState(initialSim);
  const [saving, start] = useTransition();
  const router = useRouter();
  const dirty = JSON.stringify(plan) !== JSON.stringify(initialPlan);
  const simDirty = JSON.stringify(sim) !== JSON.stringify(initialSim);
  useEffect(() => {
    if (!dirty && !simDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, simDirty]);
  const save = () =>
    start(async () => {
      const r = await savePlanAction(plan);
      if (r.ok) {
        toast("Plan saved.");
        router.refresh();
      } else toast(r.error, { tone: "error" });
    });

  const tabs = [
    { k: "goal" as const, label: "Goal calculator" },
    { k: "projection" as const, label: "Projection" },
    { k: "targets" as const, label: "Targets" },
    { k: "simulator" as const, label: "Simulator" },
  ];
  return (
    <div>
      <div role="tablist" aria-label="Plan" className="mb-8 flex gap-1 overflow-x-auto border-b border-rule [scrollbar-width:none]">
        {tabs.map((t) => (
          <button
            key={t.k}
            role="tab"
            aria-selected={tab === t.k}
            onClick={() => {
              setTab(t.k);
              const u = new URL(window.location.href);
              u.searchParams.set("tab", t.k);
              window.history.replaceState(null, "", u);
            }}
            className={cx("-mb-px h-10 shrink-0 whitespace-nowrap border-b-2 px-3 text-[14px] font-medium transition-colors", tab === t.k ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="fade-up" key={tab}>
        {tab === "goal" && <GoalCalculator netWorth={netWorth} defaultRate={blended} />}
        {tab === "projection" && <Projection plan={plan} setPlan={setPlan} values={values} milestones={milestones} onSave={save} saving={saving} dirty={dirty} />}
        {tab === "targets" && <Targets plan={plan} setPlan={setPlan} values={values} onSave={save} saving={saving} dirty={dirty} />}
        {tab === "simulator" && (
          <Simulator
            config={sim}
            setConfig={setSim}
            holdings={values}
            benchmarks={Object.fromEntries(initialPlan.map((p) => [p.assetClass, p.benchmarkRatePct])) as Record<AssetClass, number>}
            baseYear={baseYear}
            dirty={simDirty}
          />
        )}
      </div>
    </div>
  );
}

export { futureValue };
