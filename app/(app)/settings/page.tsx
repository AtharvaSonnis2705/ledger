import fs from "node:fs";
import { pageLedger } from "@/lib/auth";
import { getDb, ledgerFile } from "@/lib/db";
import { DEMO } from "@/lib/mode";
import { buildModel } from "@/lib/model";
import { SettingsView } from "@/components/settings-view";
import { PageHeader } from "@/components/ui";

export default async function SettingsPage() {
  const { settings, m, outbound, oneClick } = await pageLedger((ledger) => {
    const rows = getDb().prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[];
    let log: string[] = [];
    try {
      log = fs.readFileSync(ledgerFile("outbound.log"), "utf8").trim().split("\n").filter(Boolean).slice(-25).reverse();
    } catch {
      /* no requests made yet */
    }
    return { settings: Object.fromEntries(rows.map((r) => [r.key, r.value])), m: buildModel("family"), outbound: log, oneClick: ledger.oneClick };
  });
  return (
    <div className="fade-up">
      <PageHeader title="Settings" subtitle={DEMO ? "Stored in your own encrypted database, deleted when the demo ends." : "Everything here is stored in the encrypted database on this computer."} />
      <div className="mt-10">
        <SettingsView settings={settings} names={m.names} hasDemo={m.hasDemo} isEmpty={m.isEmpty} outbound={outbound} demo={DEMO} oneClick={oneClick} />
      </div>
    </div>
  );
}
