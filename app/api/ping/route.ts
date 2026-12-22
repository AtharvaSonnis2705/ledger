import { readSessionCookie } from "@/lib/auth";
import { sessionLedger } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const ok = sessionLedger(await readSessionCookie()) !== null;
  return new Response(null, { status: ok ? 204 : 401, headers: { "Cache-Control": "no-store" } });
}
