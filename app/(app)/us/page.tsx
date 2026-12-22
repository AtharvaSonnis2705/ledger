import { pageLedger } from "@/lib/auth";
import { buildModel } from "@/lib/model";
import { countUndated, sectionXirr } from "@/lib/finance/sections";
import { HoldingsTable } from "@/components/holdings-table";
import { SummaryStrip } from "@/components/summary";
import { PageHeader, parseOwner } from "@/components/ui";

export default async function USPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = parseOwner((await searchParams).owner);
  const m = await pageLedger(() => buildModel(owner));
  const value = m.us.reduce((s, r) => s + r.value, 0);
  const invested = m.us.reduce((s, r) => s + r.invested, 0);
  const day = m.us.reduce((s, r) => s + r.dayChange, 0);
  const cls = m.classes.find((c) => c.assetClass === "us")!;
  const rate = m.market.usdInrUsed;

  return (
    <div className="fade-up">
      <PageHeader
        title="US stocks & ETFs"
        subtitle={
          <>
            In US dollars. Rupee figures use <span className="num">₹{rate.toFixed(2)}</span> per dollar
            {m.market.usdInrFallback ? " (not fetched yet)" : ""}.
          </>
        }
      />
      <div className="mt-8">
        <SummaryStrip costUnknown={(m.us).filter((r) => r.costUnknown).length} undated={countUndated(m.us)} value={value} invested={invested} day={day} xirr={sectionXirr(m.us, m.today, rate)} benchmarkPct={cls.benchmarkRatePct} ccy="USD" />
      </div>
      <div className="mt-12">
        <HoldingsTable
          rows={m.us}
          owner={owner}
          showIn="USD"
          emptyTitle="No US holdings yet"
          emptyBody="Add a US stock or ETF with its purchase date, or import your INDmoney export."
          addDraft={{ exchange: "US", owner: owner === "family" ? undefined : owner }}
        />
      </div>
      <p className="mt-6 text-[12px] text-faint">
        Long-term status for US shares starts after 24 months. XIRR here is in dollars, so it doesn&apos;t include the rupee&apos;s move.
      </p>
    </div>
  );
}
