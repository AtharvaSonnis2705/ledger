import { pageLedger } from "@/lib/auth";
import Link from "next/link";
import { buildModel } from "@/lib/model";
import { countUndated, sectionXirr } from "@/lib/finance/sections";
import { HoldingsTable } from "@/components/holdings-table";
import { SummaryStrip } from "@/components/summary";
import { cx, ownerHref, PageHeader, parseOwner } from "@/components/ui";

export default async function IndiaPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const owner = parseOwner(sp.owner);
  const tab = sp.tab === "stocks" || sp.tab === "funds" ? sp.tab : "all";
  const m = await pageLedger(() => buildModel(owner));
  const rows = m.india.filter((h) => (tab === "stocks" ? h.assetClass === "in_stock" : tab === "funds" ? h.assetClass === "mf" : true));
  const value = rows.reduce((s, r) => s + r.valueInr, 0);
  const invested = rows.reduce((s, r) => s + r.invested, 0);
  const day = rows.reduce((s, r) => s + r.dayChangeInr, 0);
  const cls = m.classes.filter((c) => (tab === "stocks" ? c.assetClass === "in_stock" : tab === "funds" ? c.assetClass === "mf" : c.assetClass === "in_stock" || c.assetClass === "mf"));
  const x = sectionXirr(rows, m.today, m.market.usdInrUsed);
  const bench = cls.length ? cls.reduce((s, c) => s + c.benchmarkRatePct * (c.valueInr || 1), 0) / cls.reduce((s, c) => s + (c.valueInr || 1), 0) : 12;

  const tabs = [
    { k: "all", label: "All", n: m.india.length },
    { k: "stocks", label: "Stocks", n: m.india.filter((h) => h.assetClass === "in_stock").length },
    { k: "funds", label: "Mutual funds", n: m.india.filter((h) => h.assetClass === "mf").length },
  ];

  return (
    <div className="fade-up">
      <PageHeader title="India" subtitle="Stocks on NSE/BSE and mutual funds. Prices are end-of-day closes and NAVs." />
      <div className="mt-8">
        <SummaryStrip costUnknown={(rows).filter((r) => r.costUnknown).length} undated={countUndated(rows)} value={value} invested={invested} day={day} xirr={x} benchmarkPct={bench} nwPct={m.netWorth > 0 ? (value / m.netWorth) * 100 : 0} />
      </div>
      <nav aria-label="Filter" className="mb-5 mt-12 flex gap-1 border-b border-rule">
        {tabs.map((t) => (
          <Link
            key={t.k}
            href={ownerHref("/india", owner, t.k === "all" ? {} : { tab: t.k })}
            scroll={false}
            aria-current={tab === t.k ? "page" : undefined}
            className={cx("-mb-px flex h-10 items-center gap-2 border-b-2 px-3 text-[14px] font-medium transition-colors", tab === t.k ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
            <span className="num text-[12px] text-faint">{t.n}</span>
          </Link>
        ))}
      </nav>
      <HoldingsTable
        rows={rows}
        owner={owner}
        emptyTitle={tab === "funds" ? "No mutual funds yet" : tab === "stocks" ? "No Indian stocks yet" : "No Indian holdings yet"}
        emptyBody="Add a holding with its purchase date, or import your Zerodha holdings or tradebook CSV."
        addDraft={{ exchange: tab === "funds" ? "AMFI" : "NSE", owner: owner === "family" ? undefined : owner }}
      />
    </div>
  );
}
