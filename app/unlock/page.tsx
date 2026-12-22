import { redirect } from "next/navigation";
import { browserLedger, readSessionCookie } from "@/lib/auth";
import { isInitialized, sessionLedger } from "@/lib/db";
import { DEMO } from "@/lib/mode";
import { LedgerMark } from "@/components/ledger-mark";
import { startOverAction } from "../actions";
import { DemoEntry } from "./demo-entry";
import { UnlockForm } from "./unlock-form";

export const dynamic = "force-dynamic";

export default async function UnlockPage() {
  if (sessionLedger(await readSessionCookie(), false)) redirect("/");
  const ledger = await browserLedger();
  const setup = !ledger || !isInitialized(ledger);
  if (DEMO && setup) return <DemoEntry sourceUrl={process.env.LEDGER_SOURCE_URL} />;

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-12">
      <div className="fade-up w-full max-w-[400px]">
        <div className="mb-10 flex items-center gap-2.5">
          <LedgerMark />
          <span className="text-[15px] font-medium tracking-tight">Ledger</span>
        </div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em]">{setup ? "Set a passphrase" : "Unlock"}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          {setup
            ? "Your data is encrypted with this passphrase. Store it in your password manager: if you lose it, the data can't be recovered."
            : DEMO
              ? "Your demo ledger is locked and its key is gone from memory. Only your passphrase brings it back."
              : "Your numbers are encrypted on this computer."}
        </p>
        <UnlockForm setup={setup} />
        {DEMO ? (
          <form action={startOverAction} className="mt-8">
            <button className="text-[13px] font-medium text-muted underline-offset-4 hover:text-ink hover:underline">Delete it and start over</button>
          </form>
        ) : (
          <p className="mt-10 flex items-center gap-2 text-[13px] text-faint">
            <span className="inline-block size-1.5 rounded-full bg-gain" aria-hidden />
            Running only on this computer · 127.0.0.1
          </p>
        )}
      </div>
    </main>
  );
}
