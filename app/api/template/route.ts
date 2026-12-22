import { GENERIC_TEMPLATE } from "@/lib/import/parse";

export async function GET() {
  return new Response(GENERIC_TEMPLATE + "\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="ledger-import-template.csv"' },
  });
}
