import { pageLedger } from "@/lib/auth";
import Link from "next/link";
import { buildModel } from "@/lib/model";
import { formatPct } from "@/lib/finance/format";
import { Money, PctDelta } from "@/components/display";
import { GoldTable } from "@/components/gold-table";
import { Card, PageHeader, parseOwner, Section } from "@/components/ui";

export default async function GoldPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = parseOwner((await searchParams).owner);
  const m = await pageLedger(() => buildModel(owner));
  const g = m.market.gold;
  const spot = m.market.goldUsdOz;
  const grams = m.gold.reduce((s, x) => s + x.grams, 0);
  const valueInr = m.gold.reduce((s, x) => s + x.valueInr, 0);
  const byOwner = (["me", "partner"] as const).map((o) => ({ o, grams: m.gold.filter((x) => x.owner === o).reduce((s, x) => s + x.grams, 0) }));
  const spotChg = spot?.prev ? ((spot.value - spot.prev) / spot.prev) * 100 : null;
  const inrChg = g.inrPer10g && g.prevInrPer10g ? ((g.inrPer10g - g.prevInrPer10g) / g.prevInrPer10g) * 100 : null;

  return (
    <div className="fade-up">
      <PageHeader title="Gold" subtitle="24K coins and bars. Valued at the Indian rate, with the global dollar price beside it." />

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <Card className="p-5 md:p-6">
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Global spot</div>
          <div className="num mt-2 text-[26px] font-medium tracking-[-0.02em]">{spot ? `$${spot.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "—"}</div>
          <div className="mt-1.5 text-[13px] text-muted">
            per troy ounce · <PctDelta pct={spotChg} decimals={2} />
          </div>
          <div className="mt-1 text-[13px] text-muted">
            <span className="num">{g.usdPerGram ? `$${g.usdPerGram.toFixed(2)}` : "—"}</span> per gram
          </div>
        </Card>
        <Card className="p-5 md:p-6">
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">India, 24K</div>
          <div className="num mt-2 text-[26px] font-medium tracking-[-0.02em]">{g.inrPer10g ? `₹${Math.round(g.inrPer10g).toLocaleString("en-IN")}` : "—"}</div>
          <div className="mt-1.5 text-[13px] text-muted">
            per 10 g · <PctDelta pct={inrChg} decimals={2} />
          </div>
          <div className="mt-1 text-[13px] text-muted">
            {g.isOverride ? (
              <>Your manual rate · <Link href="/settings#gold" className="text-accent hover:underline">change</Link></>
            ) : (
              <>
                Spot × ₹{m.market.usdInrUsed.toFixed(2)} + {formatPct(g.premiumPct)} premium ·{" "}
                <Link href="/settings#gold" className="text-accent hover:underline">adjust</Link>
              </>
            )}
          </div>
        </Card>
        <Card className="p-5 md:p-6">
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Your gold</div>
          <div className="mt-2 text-[26px] font-medium tracking-[-0.02em]"><Money inr={valueInr} /></div>
          <div className="mt-1.5 text-[13px] text-muted">
            <span className="num">{grams.toLocaleString("en-IN", { maximumFractionDigits: 2 })} g</span> · <Money inr={valueInr} as="USD" />
          </div>
          {owner === "family" && grams > 0 && (
            <div className="mt-1 text-[13px] text-muted">
              {byOwner.map((b, i) => (
                <span key={b.o}>
                  {i > 0 && " · "}
                  {m.names[b.o]} <span className="num text-ink-2">{b.grams} g</span>
                </span>
              ))}
            </div>
          )}
        </Card>
      </div>
      <p className="mt-4 text-[12px] text-faint">
        The Indian price is usually 6–9% above global spot because of import duty. GST (3%) isn&apos;t included. For a jeweller&apos;s exact rate, set a manual rate in Settings.
      </p>

      <Section>
        <GoldTable rows={m.gold} owner={owner} />
      </Section>
    </div>
  );
}
