import { cookies } from "next/headers";
import { pageLedger } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { DEMO } from "@/lib/mode";
import { todayIST } from "@/lib/finance/dates";
import { loadMarket, loadNames } from "@/lib/model";
import { DemoBanner } from "@/components/demo-banner";
import { DisplayProvider } from "@/components/display";
import { CommandPalette, Header, IdleWatcher, MobileNav, Sidebar } from "@/components/shell";
import { Toaster } from "@/components/toast";

// Always rendered per request (it reads the encrypted DB), so no Suspense boundaries are needed
// for useSearchParams, and the whole shell hydrates in one pass.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const c = await cookies();
  const ccy = c.get("ledger_ccy")?.value === "USD" ? "USD" : "INR";
  const hide = c.get("ledger_hide")?.value === "1";
  const { market, names, held, idleMs, expiresAt } = await pageLedger((ledger) => ({
    market: loadMarket(todayIST()),
    names: loadNames(),
    held: getDb()
      .prepare("SELECT DISTINCT i.symbol, i.name, i.asset_class FROM instruments i JOIN transactions t ON t.instrument_id=i.id ORDER BY i.name")
      .all() as { symbol: string; name: string; asset_class: string }[],
    idleMs: ledger.idleMs,
    expiresAt: ledger.expiresAt,
  }));
  const holdings = held.map((h) => ({ symbol: h.symbol, name: h.name, page: h.asset_class === "us" ? "/us" : "/india" }));

  return (
    <DisplayProvider ccy={ccy} usdInr={market.usdInrUsed} hide={hide} names={names} demo={DEMO}>
      <a href="#main" className="sr-only rounded-[9px] bg-accent px-4 py-2.5 text-[14px] font-medium text-accent-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70]">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          {expiresAt !== null && <DemoBanner expiresAt={expiresAt} />}
          <Header asOf={market.pricesAsOf} stale={market.stale} />
          <main id="main" tabIndex={-1} className="mx-auto w-full outline-none max-w-[1240px] flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-20 md:pt-10 xl:px-10">{children}</main>
        </div>
      </div>
      <MobileNav />
      <CommandPalette holdings={holdings} />
      <IdleWatcher idleMs={idleMs} />
      <Toaster />
    </DisplayProvider>
  );
}
