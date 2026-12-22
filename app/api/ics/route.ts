// Calendar file of FD maturity dates. Titles name the bank and owner only, never amounts,
// because calendars sync to the cloud.
import { withSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { loadNames } from "@/lib/model";
import type { Names } from "@/lib/people";
import type { Owner } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  let data: { fds: { id: number; owner: Owner; bank: string; maturity_date: string }[]; names: Names };
  try {
    data = await withSession(async () => ({
      fds: getDb().prepare("SELECT id, owner, bank, maturity_date FROM fds WHERE status='active' ORDER BY maturity_date").all() as typeof data.fds,
      names: loadNames(),
    }));
  } catch {
    return new Response("Locked", { status: 401 });
  }
  const { fds, names } = data;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ledger//FD maturities//EN", "CALSCALE:GREGORIAN"];
  for (const f of fds) {
    const d = f.maturity_date.replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:ledger-fd-${f.id}-${d}@ledger.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `SUMMARY:${esc(`FD matures — ${f.bank} (${names[f.owner]})`)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:FD maturity", "TRIGGER:-P7D", "END:VALARM",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:FD maturity", "TRIGGER:-P1D", "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="fd-maturities.ics"' },
  });
}
