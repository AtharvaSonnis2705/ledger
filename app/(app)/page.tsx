import { pageLedger } from "@/lib/auth";
import Link from "next/link";
import { ArrowRight, BellRing, Upload, Landmark } from "lucide-react";
import { buildModel } from "@/lib/model";
import { formatDate } from "@/lib/finance/dates";
import { formatPct } from "@/lib/finance/format";
import { classColor } from "@/lib/colors";
import { CLASS_LABEL, CLASS_SHORT } from "@/lib/types";
import { label, possessive } from "@/lib/people";
import { CountUpMoney, Delta, Money, PctDelta } from "@/components/display";
import { TrendChart } from "@/components/charts";
import { IncludePropertyToggle, LoadDemoButton } from "@/components/action-buttons";
import { Badge, Card, cx, EmptyState, LinkButton, OwnerTag, ownerHref, parseOwner, Section } from "@/components/ui";

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = parseOwner((await searchParams).owner);
  const m = await pageLedger(() => buildModel(owner));
  const heading = owner === "family" ? "Family net worth" : `${possessive(m.names[owner])} net worth`;

  if (m.isEmpty) {
    return (
      <div className="fade-up mx-auto max-w-2xl pt-8 md:pt-16">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Nothing tracked yet</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          Start with your FDs, or import holdings from Zerodha and INDmoney. Everything is encrypted with your passphrase.
        </p>
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <Link href="/fds?add=1" className="group rounded-[12px] border border-rule bg-surface p-5 transition-colors hover:border-rule-strong">
            <Landmark size={18} className="text-accent" aria-hidden />
            <div className="mt-3 font-medium">Add an FD</div>
            <div className="mt-1 text-[13px] text-muted">Bank, amount, rate and dates. Maturity is worked out for you.</div>
          </Link>
          <Link href="/import" className="group rounded-[12px] border border-rule bg-surface p-5 transition-colors hover:border-rule-strong">
            <Upload size={18} className="text-accent" aria-hidden />
            <div className="mt-3 font-medium">Import holdings</div>
            <div className="mt-1 text-[13px] text-muted">Zerodha holdings or tradebook CSV, INDmoney, or the Ledger template.</div>
          </Link>
        </div>
        <div className="mt-6 flex items-center gap-3 text-[13px] text-muted">
          <LoadDemoButton variant="ghost" />
          <span>to see how it works first.</span>
        </div>
      </div>
    );
  }

  const nextFds = m.fds.filter((f) => f.status === "active" && !f.stats.isMatured).slice(0, 3);
  const movers = [...m.india, ...m.us].filter((h) => h.dayChangeInr !== 0).sort((a, b) => b.dayChangeInr - a.dayChangeInr);
  const gainers = movers.filter((h) => h.dayChangeInr > 0).slice(0, 3);
  const losers = movers.filter((h) => h.dayChangeInr < 0).reverse().slice(0, 3);
  const invested = m.classes.filter((c) => c.valueInr > 0 || c.targetPct > 0);
  const gapPct = m.xirrAll !== null && m.blendedBenchmarkPct !== null ? m.xirrAll * 100 - m.blendedBenchmarkPct : null;

  return (
    <div className="fade-up">
      {m.alerts.length > 0 && (
        <div className="mb-8 flex flex-col gap-2">
          {m.alerts.slice(0, 2).map((a) => (
            <Link
              key={a.fdId}
              href={ownerHref("/fds", owner)}
              className="group flex items-center gap-3 rounded-[10px] border border-warn/25 bg-warn-soft px-4 py-3 text-[14px] text-ink transition-colors hover:border-warn/50"
            >
              <BellRing size={16} className="shrink-0 text-warn" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {possessive(m.names[a.owner])} {a.bank} FD
                </span>{" "}
                {a.matured ? "has matured." : `matures in ${a.daysLeft} day${a.daysLeft === 1 ? "" : "s"}.`}{" "}
                <span className="text-muted">
                  <Money inr={a.amount} /> {a.matured ? "is waiting." : "will be paid out."}
                </span>
              </span>
              <ArrowRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          ))}
        </div>
      )}

      {/* Hero: the 5-second answer */}
      <section aria-labelledby="nw-h">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 id="nw-h" className="text-[14px] font-medium text-muted">
            {heading}
          </h1>
          {m.hasDemo && <Badge tone="warn">Demo data</Badge>}
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <CountUpMoney inr={m.netWorth} className="text-[40px] font-medium leading-[1.05] tracking-[-0.035em] sm:text-[48px] md:text-[56px]" />
          <span className="text-[18px] text-muted md:text-[20px]">
            ≈ <Money inr={m.netWorth} as="USD" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">
          <span className="inline-flex items-center gap-2">
            <Delta inr={m.dayChangeInr} pct={m.dayChangePct} size="md" className="font-medium" />
            <span className="text-muted">today</span>
          </span>
          {m.propertyValue > 0 && (
            <span className="inline-flex items-center gap-3 text-[13px] text-muted">
              <span aria-hidden className="hidden h-4 w-px bg-rule-strong sm:inline-block" />
              <span>
                Property <Money inr={m.propertyValue} short /> {m.includeProperty ? "included" : "not included"}
              </span>
              <IncludePropertyToggle on={m.includeProperty} />
            </span>
          )}
        </div>
        <div className="mt-7">
          <TrendChart history={m.history} today={m.today} />
        </div>
      </section>

      {/* Allocation */}
      <Section
        id="alloc"
        title="Where it's invested"
        description={
          <>
            Share of liquid net worth against your family target. <Link href="/plan?tab=targets" className="text-accent underline-offset-2 hover:underline">Edit targets</Link>
          </>
        }
      >
        <Card className="p-5 md:p-6">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label="Allocation by asset class">
            {m.classes
              .filter((c) => c.pct > 0)
              .map((c) => (
                <div key={c.assetClass} className="h-full transition-[width] duration-500 first:rounded-l-full last:rounded-r-full" style={{ width: `${c.pct}%`, background: classColor(c.assetClass) }} title={`${CLASS_LABEL[c.assetClass]} ${formatPct(c.pct)}`} />
              ))}
          </div>
          <div className="mt-6">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="text-left text-[12px] text-muted">
                  <th className="pb-3 font-medium">Asset</th>
                  <th className="pb-3 text-right font-medium">Value</th>
                  <th className="pb-3 text-right font-medium">Share</th>
                  <th className="hidden pb-3 text-right font-medium sm:table-cell">Target</th>
                  <th className="hidden pb-3 text-right font-medium md:table-cell">To reach target</th>
                  <th className="hidden pb-3 text-right font-medium sm:table-cell">Return vs expected</th>
                </tr>
              </thead>
              <tbody>
                {invested.map((c) => (
                  <tr key={c.assetClass} className="border-t border-rule">
                    <td className="py-3">
                      <span className="inline-flex items-center gap-2.5">
                        <span className="size-2.5 rounded-[3px]" style={{ background: classColor(c.assetClass) }} aria-hidden />
                        {CLASS_LABEL[c.assetClass]}
                      </span>
                      <span className="mt-0.5 block pl-5 text-[12px] text-muted sm:hidden">
                        Target {formatPct(c.targetPct, { decimals: 0 })}
                        {Math.abs(c.driftPct) >= 2 ? ` · ${c.driftPct > 0 ? "over" : "under"} by ${formatPct(Math.abs(c.driftPct), { decimals: 0 })}` : " · on track"}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <Money inr={c.valueInr} short />
                    </td>
                    <td className="num py-3 text-right">{formatPct(c.pct)}</td>
                    <td className="hidden py-3 text-right sm:table-cell">
                      <span className="num text-muted">{formatPct(c.targetPct, { decimals: 0 })}</span>
                      {Math.abs(c.driftPct) >= 2 && (
                        <Badge tone={c.driftPct > 0 ? "warn" : "neutral"} className="ml-2">
                          {c.driftPct > 0 ? "over" : "under"} {formatPct(Math.abs(c.driftPct), { decimals: 0 })}
                        </Badge>
                      )}
                    </td>
                    <td className="hidden py-3 text-right text-muted md:table-cell">
                      {Math.abs(c.toMoveInr) < 1000 ? "On target" : <><span>{c.toMoveInr > 0 ? "Add " : "Reduce "}</span><Money inr={Math.abs(c.toMoveInr)} short /></>}
                    </td>
                    <td className="hidden py-3 text-right sm:table-cell">
                      {c.xirr === null ? (
                        <span className="text-faint">—</span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className="num">{formatPct(c.xirr * 100)}</span>
                          <PctDelta pct={c.xirr * 100 - c.benchmarkRatePct} className="text-[12px]" />
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>

      <div className="mt-12 grid gap-10 md:mt-14 lg:grid-cols-2 lg:gap-8">
        {/* Returns */}
        <section aria-labelledby="ret-h">
          <h2 id="ret-h" className="mb-4 text-[15px] font-semibold tracking-[-0.01em]">
            Your real return
          </h2>
          <Card className="p-5 md:p-6">
            {m.xirrAll === null ? (
              <p className="text-[14px] text-muted">Add purchase dates to your holdings to see your true yearly return (XIRR).</p>
            ) : (
              <>
                <div className="flex items-baseline gap-3">
                  <span className="num text-[32px] font-medium tracking-[-0.02em]">{formatPct(m.xirrAll * 100)}</span>
                  <span className="text-[14px] text-muted">a year, all investments (XIRR)</span>
                </div>
                <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
                  Your expected mix returns <span className="num">{formatPct(m.blendedBenchmarkPct)}</span>.{" "}
                  {gapPct !== null && (
                    <>
                      You&apos;re{" "}
                      <span className={cx("num font-medium", gapPct >= 0 ? "text-gain" : "text-loss")}>
                        {formatPct(Math.abs(gapPct))} {gapPct >= 0 ? "ahead" : "behind"}
                      </span>
                      {m.benchmarkGapInr !== null && (
                        <>
                          , about <Money inr={Math.abs(m.benchmarkGapInr)} short className={m.benchmarkGapInr >= 0 ? "text-gain" : "text-loss"} /> {m.benchmarkGapInr >= 0 ? "more" : "less"} than if everything had grown at the expected rates
                        </>
                      )}
                      .
                    </>
                  )}
                </p>
              </>
            )}
            <div className="mt-5 border-t border-rule pt-4">
              <Link href={ownerHref("/plan", owner)} className="inline-flex items-center gap-1.5 text-[14px] font-medium text-accent hover:underline">
                See where this gets you <ArrowRight size={14} aria-hidden />
              </Link>
            </div>
          </Card>
        </section>

        {/* Next maturities */}
        <section aria-labelledby="mat-h">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 id="mat-h" className="text-[15px] font-semibold tracking-[-0.01em]">
              Next FD maturities
            </h2>
            <Link href={ownerHref("/fds", owner)} className="text-[13px] text-muted hover:text-ink">
              All FDs
            </Link>
          </div>
          {nextFds.length === 0 ? (
            <EmptyState title="No upcoming maturities" action={<LinkButton href="/fds?add=1">Add an FD</LinkButton>} />
          ) : (
            <Card className="divide-y divide-rule">
              {nextFds.map((f) => (
                <div key={f.id} className="flex items-center gap-4 px-5 py-4">
                  <div className="w-14 shrink-0 text-center">
                    <div className={cx("num text-[22px] font-medium leading-none", f.stats.daysLeft <= 7 ? "text-warn" : "")}>{f.stats.daysLeft}</div>
                    <div className="mt-1 text-[11px] text-muted">day{f.stats.daysLeft === 1 ? "" : "s"}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{f.bank}</span>
                      {owner === "family" && <OwnerTag owner={f.owner} />}
                    </div>
                    <div className="mt-0.5 text-[13px] text-muted">
                      {formatDate(f.maturityDate)} · {formatPct(f.ratePct, { decimals: 2 })}
                    </div>
                  </div>
                  <div className="text-right">
                    <Money inr={f.stats.maturityAmount} className="font-medium" />
                    <div className="mt-0.5 text-[12px] text-gain">
                      +<Money inr={f.stats.totalInterest} short />
                    </div>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </section>
      </div>

      {(gainers.length > 0 || losers.length > 0) && (
        <Section id="movers" title="Today's movers" description="Biggest changes since the previous close, in rupees.">
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { title: "Up", rows: gainers },
              { title: "Down", rows: losers },
            ].map((col) => (
              <Card key={col.title} className="p-2">
                <div className="px-3 pb-1 pt-2 text-[12px] font-medium uppercase tracking-[0.06em] text-muted">{col.title}</div>
                {col.rows.length === 0 ? (
                  <p className="px-3 py-3 text-[14px] text-muted">Nothing {col.title.toLowerCase()} today.</p>
                ) : (
                  col.rows.map((h) => (
                    <Link key={h.key} href={ownerHref(h.assetClass === "us" ? "/us" : "/india", owner, { q: h.symbol })} className="flex items-center justify-between gap-3 rounded-[8px] px-3 py-2.5 transition-colors hover:bg-surface-2">
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-medium">{h.assetClass === "mf" ? h.name : h.symbol}</span>
                        <span className="block truncate text-[12px] text-muted">{h.assetClass === "mf" ? "Mutual fund" : h.name}</span>
                      </span>
                      <span className="text-right text-[14px]">
                        <Delta inr={h.dayChangeInr} showPct={false} />
                        <span className="block text-[12px]">
                          <PctDelta pct={h.dayChangePct} decimals={2} />
                        </span>
                      </span>
                    </Link>
                  ))
                )}
              </Card>
            ))}
          </div>
        </Section>
      )}

      {/* Market strip */}
      <Section id="markets" title="Markets" description={m.market.usdInrFallback ? "USD/INR hasn't been fetched yet. Using ₹85.00 until it is." : undefined}>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-rule bg-rule md:grid-cols-5 [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1">
          {[
            { label: "USD / INR", q: m.market.usdInr, fmt: (v: number) => `₹${v.toFixed(2)}` },
            { label: "Gold, $/oz", q: m.market.goldUsdOz, fmt: (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}` },
            {
              label: "Gold 24K, ₹/10 g",
              q: m.market.gold.inrPer10g ? { value: m.market.gold.inrPer10g, prev: m.market.gold.prevInrPer10g } : null,
              fmt: (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`,
            },
            { label: "Nifty 50", q: m.market.nifty, fmt: (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 0 }) },
            { label: "S&P 500", q: m.market.spx, fmt: (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 0 }) },
          ].map((x) => {
            const chg = x.q && x.q.prev ? ((x.q.value - x.q.prev) / x.q.prev) * 100 : null;
            return (
              <div key={x.label} className="bg-surface px-4 py-4">
                <div className="text-[12px] text-muted">{x.label}</div>
                <div className="num mt-1.5 text-[16px] font-medium">{x.q ? x.fmt(x.q.value) : "—"}</div>
                <div className="mt-0.5 text-[12px]">
                  <PctDelta pct={chg} decimals={2} />
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[12px] text-faint">
          {CLASS_SHORT.gold} in ₹ uses global spot × USD/INR + {formatPct(m.market.gold.premiumPct, { decimals: 1 })} India premium{m.market.gold.isOverride ? " (your manual rate is on)" : ""}. Viewing: {label(m.names, owner)}.
        </p>
      </Section>
    </div>
  );
}
