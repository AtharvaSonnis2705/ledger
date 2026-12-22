// Encrypted backup download, and restore (needs the passphrase that made the backup).
import { clearSessionCookie, withSession } from "@/lib/auth";
import { exportBackup, restoreBackup } from "@/lib/db";
import { DEMO } from "@/lib/mode";

export const dynamic = "force-dynamic";

export async function GET() {
  let backup: Buffer;
  try {
    backup = await withSession(async () => exportBackup());
  } catch {
    return new Response("Locked", { status: 401 });
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(backup), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="ledger-${stamp}.ledgerbackup"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(req: Request) {
  // Refused before the body is read, so the demo can't be made to buffer large uploads.
  if (DEMO) return Response.json({ ok: false, error: "Restoring is turned off in the demo." }, { status: 403 });
  try {
    return await withSession(async () => {
      const form = await req.formData();
      const file = form.get("file");
      const pass = String(form.get("passphrase") ?? "");
      if (!(file instanceof File) || file.size > 200 * 1024 * 1024) return Response.json({ ok: false, error: "Choose a .ledgerbackup file." }, { status: 400 });
      const r = await restoreBackup(Buffer.from(await file.arrayBuffer()), pass);
      if (r.ok) await clearSessionCookie();
      return Response.json(r, { status: r.ok ? 200 : 400 });
    });
  } catch {
    return Response.json({ ok: false, error: "Locked" }, { status: 401 });
  }
}
