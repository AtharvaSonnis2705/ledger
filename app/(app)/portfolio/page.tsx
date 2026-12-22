import { pageLedger } from "@/lib/auth";
import Link from "next/link";
import { buildModel } from "@/lib/model";
import { countUndated, sectionXirr } from "@/lib/finance/sections";
import { formatPct } from "@/lib/finance/format";
import { Delta, Money, PctDelta } from "@/components/display";
import { HoldingsTable } from "@/components/holdings-table";
import { Card, cx, ownerHref, PageHeader, parseOwner, Section } from "@/components/ui";

/** Combined India + US equity, in US dollars by default (₹ on request). */
export default async function PortfolioPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const owner = parseOwner(sp.owner);
  const showIn = sp.in === "INR" ? "INR" : "USD";
  // Per-owner split (always both, regardless of the filter, when on Family).
  const { m, split } = await pageLedger(() => ({
    m: buildModel(owner),
    split: owner === "family" ? (["me", "partner"] as const).map((o) => ({ o, mm: buildModel(o) })) : [],
  }));
  const rate = m.market.usdInrUsed;
  const rows = [...m.india, ...m.us];
  const Amount = ({ inr, short, sign, className }: { inr: number; short?: boolean; sign?: boolean; className?: string }) => <Money inr={inr} as={showIn} short={short} sign={sign} className={className} />;

  const part = (list: typeof rows) => {
    const value = list.reduce((s, r) => s + r.valueInr, 0);
    const invested = list.reduce((s, r) => s + (r.currency === "USD" ? r.invested * rate : r.invested), 0);
    const day = list.reduce((s, r) => s + r.dayChangeInr, 0);
    return { value, invested, pnl: value - invested, day, x: sectionXirr(list, m.today, rate, showIn) };
  };
  const total = part(rows);
  const india = part(m.india);
  const us = part(m.us);
  const owners = split.map(({ o, mm }) => ({ o, ...part([...mm.india, ...mm.us]) }));

  const toggle = (v: "USD" | "INR") => ownerHref("/portfolio", owner, v === "INR" ? { in: "INR" } : {});

  return (
    <div className="fade-up">
      <PageHeader
        title="Portfolio"
        subtitle={
          <>
            Indian and US equity together. Indian values converted at <span className="num">₹{rate.toFixed(2)}</span> = $1
            {m.market.usdInr ? ` (${m.market.usdInr.date})` : " (not fetched yet)"}.
          </>
        }
        actions={
          <div role="radiogroup" aria-label="Show portfolio in" className="grid grid-cols-2 rounded-[10px] bg-surface-2 p-[3px]">
            {(["USD", "INR"] as const).map((v) => (
              <Link key={v} href={toggle(v)} scroll={false} role="radio" aria-checked={showIn === v} className={cx("flex h-8 items-center justify-center rounded-[7px] px-3 text-[13px] font-medium transition-colors", showIn === v ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:text-ink")}>
                {v === "USD" ? "In $" : "In ₹"}
              </Link>
            ))}
          </div>
        }
      />

      <div className="mt-8 flex flex-wrap items-end gap-x-10 gap-y-6">
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Equity portfolio</div>
          <div className="mt-2"><Amount inr={total.value} className="text-[40px] font-medium leading-none tracking-[-0.03em] md:text-[48px]" /></div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
            <Delta inr={showIn === "USD" ? undefined : total.day} usd={showIn === "USD" ? total.day / rate : undefined} pct={total.value - total.day > 0 ? (total.day / (total.value - total.day)) * 100 : null} />
            <span className="text-muted">today</span>
            <span className="text-muted">
              ≈ <Money inr={total.value} as={showIn === "USD" ? "INR" : "USD"} />
            </span>
          </div>
        </div>
        <div className="flex gap-10">
          <div>
            <div className="text-[12px] text-muted">Profit</div>
            <div className={cx("mt-1 text-[18px] font-medium", total.pnl >= 0 ? "text-gain" : "text-loss")}><Amount inr={total.pnl} sign /></div>
            <div className="mt-0.5 text-[12px]"><PctDelta pct={total.invested > 0 ? (total.pnl / total.invested) * 100 : null} /></div>
          </div>
          <div>
            <div className="text-[12px] text-muted">XIRR {showIn === "USD" ? "in $" : "in ₹"}</div>
            <div className="num mt-1 text-[18px] font-medium">{total.x === null ? "—" : formatPct(total.x * 100)}</div>
            <div className="mt-0.5 text-[12px] text-muted">{countUndated(rows) > 0 ? `excl. ${countUndated(rows)} undated` : "all holdings"}</div>
          </div>
        </div>
      </div>

      <div className="mt-12 grid gap-4 md:grid-cols-2">
        {[
          { label: "India", sub: "Stocks + mutual funds", d: india, href: "/india" },
          { label: "US", sub: "Stocks + ETFs", d: us, href: "/us" },
        ].map((x) => (
          <Link key={x.label} href={ownerHref(x.href, owner)} className="group block">
            <Card className="p-5 transition-colors group-hover:border-rule-strong md:p-6">
              <div className="flex items-baseline justify-between">
                <div>
                  <div className="font-medium">{x.label}</div>
                  <div className="text-[12px] text-muted">{x.sub}</div>
                </div>
                <span className="num text-[13px] text-muted">{formatPct(total.value > 0 ? (x.d.value / total.value) * 100 : 0)}</span>
              </div>
              <div className="mt-4 flex items-end justify-between gap-4">
                <Amount inr={x.d.value} className="text-[24px] font-medium tracking-[-0.02em]" />
                <div className="text-right text-[13px]">
                  <div className={x.d.pnl >= 0 ? "text-gain" : "text-loss"}><Amount inr={x.d.pnl} sign short /></div>
                  <div className="text-muted">XIRR <span className="num text-ink-2">{x.d.x === null ? "—" : formatPct(x.d.x * 100)}</span></div>
                </div>
              </div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${total.value > 0 ? (x.d.value / total.value) * 100 : 0}%` }} />
              </div>
            </Card>
          </Link>
        ))}
      </div>

      {owners.length > 0 && (
        <Section title="By person">
          <Card className="divide-y divide-rule">
            {owners.map((o) => (
              <div key={o.o} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
                <div className="w-20 truncate font-medium">{m.names[o.o]}</div>
                <div className="flex-1">
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                    <div className="h-full rounded-full bg-[var(--chart-4)]" style={{ width: `${total.value > 0 ? (o.value / total.value) * 100 : 0}%` }} />
                  </div>
                </div>
                <div className="w-32 text-right"><Amount inr={o.value} /></div>
                <div className="w-24 text-right text-[13px]"><PctDelta pct={o.invested > 0 ? (o.pnl / o.invested) * 100 : null} /></div>
                <div className="hidden w-28 text-right text-[13px] text-muted sm:block">XIRR <span className="num text-ink-2">{o.x === null ? "—" : formatPct(o.x * 100)}</span></div>
              </div>
            ))}
          </Card>
        </Section>
      )}

      <Section title="All holdings" description={`Weights are share of this equity portfolio. Shown in ${showIn === "USD" ? "dollars" : "rupees"}.`}>
        <HoldingsTable rows={reweight(rows)} owner={owner} showIn={showIn} showClass emptyTitle="No equity holdings yet" emptyBody="Add Indian or US holdings to see them combined here." addDraft={{ exchange: "NSE", owner: owner === "family" ? undefined : owner }} />
      </Section>
      <p className="mt-6 text-[12px] text-faint">Converted returns use today&apos;s rate for past purchases too, so they don&apos;t capture currency moves over time.</p>
    </div>
  );
}

function reweight<T extends { valueInr: number; weightPct: number }>(rows: T[]): T[] {
  const tot = rows.reduce((s, r) => s + r.valueInr, 0);
  return rows.map((r) => ({ ...r, weightPct: tot > 0 ? (r.valueInr / tot) * 100 : 0 }));
}
