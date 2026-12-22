import { pageLedger } from "@/lib/auth";
import { buildModel } from "@/lib/model";
import { CashView } from "@/components/cash-view";
import { Money } from "@/components/display";
import { PageHeader, parseOwner } from "@/components/ui";

export default async function CashPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = parseOwner((await searchParams).owner);
  const m = await pageLedger(() => buildModel(owner));
  const cash = m.cash.reduce((s, c) => s + c.valueInr, 0);
  return (
    <div className="fade-up">
      <PageHeader title="Cash & property" />
      <div className="mt-8 flex flex-wrap gap-x-12 gap-y-6">
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Cash</div>
          <div className="mt-2 text-[28px] font-medium tracking-[-0.02em]"><Money inr={cash} /></div>
        </div>
        <div>
          <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Property</div>
          <div className="mt-2 text-[28px] font-medium tracking-[-0.02em] text-ink-2"><Money inr={m.propertyValue} /></div>
        </div>
      </div>
      <CashView cash={m.cash} property={m.property} owner={owner} includeProperty={m.includeProperty} />
    </div>
  );
}
