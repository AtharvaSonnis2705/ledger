import { pageLedger } from "@/lib/auth";
import { buildModel } from "@/lib/model";
import { addMonths, fyRange, fyStartYear } from "@/lib/finance/dates";
import { getDb } from "@/lib/db";
import { Money } from "@/components/display";
import { LadderChart } from "@/components/charts";
import { FdTable } from "@/components/fd-table";
import { Card, cx, PageHeader, parseOwner, Section } from "@/components/ui";

export default async function FdsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = parseOwner((await searchParams).owner);
  const m = await pageLedger(() => buildModel(owner));
  const live = m.fds.filter((f) => f.status === "active");
  const count = { me: live.filter((f) => f.owner === "me").length, partner: live.filter((f) => f.owner === "partner").length };
  const principal = live.reduce((s, f) => s + f.principal, 0);
  const atMaturity = live.reduce((s, f) => s + f.stats.maturityAmount, 0);
  const earned = live.reduce((s, f) => s + f.stats.interestToDate, 0);
  const curFY = fyStartYear(m.today);
  const fyRow = m.fyRows.find((r) => r.fy === curFY);
  const key = owner === "family" ? "family" : owner;
  const banks = await pageLedger(() => (getDb().prepare("SELECT DISTINCT bank FROM fds ORDER BY bank").all() as { bank: string }[]).map((b) => b.bank));

  // Maturity ladder: next 24 months, amount paid out each month.
  const months: { month: string; label: string; me: number; partner: number }[] = [];
  const startMonth = m.today.slice(0, 7) + "-01";
  for (let i = 0; i < 24; i++) {
    const d = addMonths(startMonth, i);
    const dt = new Date(d + "T00:00:00Z");
    months.push({
      month: d.slice(0, 7),
      label: dt.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }) + (dt.getUTCMonth() === 0 || i === 0 ? ` ’${String(dt.getUTCFullYear()).slice(2)}` : ""),
      me: 0,
      partner: 0,
    });
  }
  for (const f of live) {
    if (f.stats.isMatured) continue;
    const slot = months.find((x) => x.month === f.maturityDate.slice(0, 7));
    if (slot) slot[f.owner] += f.stats.maturityAmount;
  }
  const ladderTotal = months.reduce((s, x) => s + x.me + x.partner, 0);

  return (
    <div className="fade-up">
      <PageHeader title="Fixed deposits" subtitle="Cumulative FDs, compounded quarterly and paid at maturity, the way Indian banks calculate them." />

      <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-7 md:grid-cols-4 md:gap-x-10">
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Active FDs</div>
          <div className="num mt-2 text-[30px] font-medium leading-none tracking-[-0.02em]">{live.length}</div>
          <div className="mt-2 text-[13px] text-muted">
            {owner === "family" ? (
              <>
                {m.names.me} <span className="num text-ink-2">{count.me}</span> · {m.names.partner} <span className="num text-ink-2">{count.partner}</span>
              </>
            ) : (
              "deposits"
            )}
          </div>
        </div>
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Principal</div>
          <div className="mt-2 text-[20px] font-medium leading-tight"><Money inr={principal} /></div>
          <div className="mt-1.5 text-[13px] text-muted">counts in net worth</div>
        </div>
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">At maturity</div>
          <div className="mt-2 text-[20px] font-medium leading-tight"><Money inr={atMaturity} /></div>
          <div className="mt-1.5 text-[13px] text-gain">+<Money inr={atMaturity - principal} /> interest</div>
        </div>
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Interest this FY</div>
          <div className="mt-2 text-[20px] font-medium leading-tight">{fyRow ? <Money inr={fyRow[key]} /> : "—"}</div>
          <div className="mt-1.5 text-[13px] text-muted">
            {fyRow?.toDate ? (
              <>
                <Money inr={fyRow.toDate[key]} /> so far · <span className="whitespace-nowrap">{fyRange(curFY).label}</span>
              </>
            ) : (
              fyRange(curFY).label
            )}
          </div>
        </div>
      </div>
      <p className="mt-6 text-[13px] text-muted">
        Interest earned so far on active FDs: <Money inr={earned} className="text-ink-2" />. It&apos;s counted in net worth only when each FD matures.
      </p>

      <Section title="Your FDs">
        <FdTable fds={m.fds} owner={owner} banks={banks} />
      </Section>

      <div className="mt-12 grid gap-10 md:mt-14 xl:grid-cols-[1.3fr_1fr] xl:gap-8">
        <section aria-labelledby="ladder-h">
          <div className="mb-4">
            <h2 id="ladder-h" className="text-[15px] font-semibold tracking-[-0.01em]">Money freeing up</h2>
            <p className="mt-1 text-[13px] text-muted">
              Maturity amounts by month, next 24 months{ladderTotal > 0 ? <> · <Money inr={ladderTotal} short /> in total</> : null}.
            </p>
          </div>
          <Card className="p-4 md:p-5">
            {ladderTotal === 0 ? (
              <p className="py-10 text-center text-[14px] text-muted">Nothing matures in the next 24 months.</p>
            ) : (
              <>
                <LadderChart data={months} />
                {owner === "family" && (
                  <div className="mt-3 flex gap-4 text-[12px] text-muted">
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--chart-1)]" />{m.names.me}</span>
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--chart-4)]" />{m.names.partner}</span>
                  </div>
                )}
              </>
            )}
          </Card>
        </section>

        <section aria-labelledby="fy-h">
          <div className="mb-4">
            <h2 id="fy-h" className="text-[15px] font-semibold tracking-[-0.01em]">Interest by financial year</h2>
            <p className="mt-1 text-[13px] text-muted">Accrued April to March, the way TDS and your ITR count it. Includes withdrawn FDs.</p>
          </div>
          <Card className="overflow-hidden">
            {m.fyRows.length === 0 ? (
              <p className="px-5 py-10 text-center text-[14px] text-muted">Add an FD to see interest by year.</p>
            ) : (
              <table className="w-full text-[14px]">
                <thead>
                  <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:px-4 [&>th]:pb-3 [&>th]:pt-3.5 [&>th]:font-medium">
                    <th>Year</th>
                    <th className="text-right">{m.names.me}</th>
                    <th className="text-right">{m.names.partner}</th>
                    <th className="text-right">Family</th>
                  </tr>
                </thead>
                <tbody>
                  {m.fyRows.map((r) => (
                    <tr key={r.fy} className={cx("border-b border-rule last:border-0 [&>td]:px-4 [&>td]:py-3", r.isCurrent && "bg-accent-soft/50")}>
                      <td className="whitespace-nowrap">
                        <span className={cx(r.isCurrent && "font-medium")}>{r.label}</span>
                        {r.isCurrent && <span className="ml-2 text-[12px] text-accent">now</span>}
                        {r.isFuture && <span className="ml-2 text-[12px] text-faint">expected</span>}
                      </td>
                      <td className="text-right"><Money inr={r.me} short /></td>
                      <td className="text-right"><Money inr={r.partner} short /></td>
                      <td className="text-right font-medium"><Money inr={r.family} short /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
