import { pageLedger } from "@/lib/auth";
import { buildModel, getSetting } from "@/lib/model";
import { todayIST } from "@/lib/finance/dates";
import { parseSimConfig, SIM_SETTING_KEY } from "@/lib/simulator-config";
import { PlanView } from "@/components/plan-view";
import { PageHeader } from "@/components/ui";
import type { AssetClass } from "@/lib/types";

// Plan is always family-level (one set of targets), so it ignores the person filter for targets
// and projections, but the goal calculator can start from the filtered net worth.
export default async function PlanPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const tab = sp.tab === "projection" || sp.tab === "targets" || sp.tab === "simulator" ? sp.tab : "goal";
  const { fam, savedSim } = await pageLedger(() => ({ fam: buildModel("family"), savedSim: getSetting(SIM_SETTING_KEY, "") }));
  const values = Object.fromEntries(fam.classes.map((c) => [c.assetClass, c.valueInr])) as Record<AssetClass, number>;
  const baseYear = Number(todayIST().slice(0, 4));
  const benchmarks = Object.fromEntries(fam.plan.map((p) => [p.assetClass, p.benchmarkRatePct])) as Record<AssetClass, number>;
  const sim = parseSimConfig(savedSim, benchmarks, baseYear);
  return (
    <div className="fade-up">
      <PageHeader title="Plan" subtitle="Work out how long a goal takes, see where the family's money could be in 15 years, set your target mix, and simulate growth with withdrawals and SIPs." />
      <div className="mt-8">
        <PlanView initialTab={tab} plan={fam.plan} values={values} netWorth={fam.liquidNetWorth} milestones={fam.milestones} blended={fam.blendedBenchmarkPct ?? 10} sim={sim} baseYear={baseYear} />
      </div>
    </div>
  );
}
