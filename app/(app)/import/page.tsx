import { pageLedger } from "@/lib/auth";
import { ImportView } from "@/components/import-view";
import { PageHeader } from "@/components/ui";

export default async function ImportPage() {
  await pageLedger(() => null); // signed-in check only
  return (
    <div className="fade-up">
      <PageHeader title="Import" subtitle="Bring in holdings from your broker. You'll see exactly what changes before anything is saved." />
      <div className="mt-10">
        <ImportView />
      </div>
    </div>
  );
}
