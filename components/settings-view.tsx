"use client";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Download, Loader2, ShieldCheck, Upload } from "lucide-react";
import { changePassphraseAction, saveNamesAction, saveSettingsAction, wipeAllAction, type ActionResult } from "@/app/actions";
import { MAX_NAME, type Names } from "@/lib/people";
import { LoadDemoButton, RemoveDemoButton } from "./action-buttons";
import { Field, inputCls, keepValues } from "./forms";
import { toast } from "./toast";
import { btn, Card, cx } from "./ui";

function useToastResult(state: ActionResult | null, after?: () => void) {
  const router = useRouter();
  const seen = useRef<ActionResult | null>(null);
  useEffect(() => {
    if (state && state !== seen.current) {
      seen.current = state;
      if (state.ok) {
        toast(state.message ?? "Saved.");
        after?.();
        router.refresh();
      }
    }
  }, [state, router, after]);
}

function Block({ id, title, desc, children }: { id?: string; title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="grid gap-4 border-t border-rule py-10 first:border-0 first:pt-0 md:grid-cols-[260px_1fr] md:gap-10">
      <div>
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        {desc && <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{desc}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function SettingsView({ settings, names, hasDemo, isEmpty, outbound, demo, oneClick }: { settings: Record<string, string>; names: Names; hasDemo: boolean; isEmpty: boolean; outbound: string[]; demo: boolean; oneClick: boolean }) {
  const [s0, saveNames, p0] = useActionState(saveNamesAction, null);
  useToastResult(s0);
  const [s1, saveSettings, p1] = useActionState(saveSettingsAction, null);
  useToastResult(s1);
  const passForm = useRef<HTMLFormElement>(null);
  const [s2, changePass, p2] = useActionState(changePassphraseAction, null);
  useToastResult(s2, () => passForm.current?.reset());
  const [restoring, startRestore] = useTransition();
  const [restoreErr, setRestoreErr] = useState<string | null>(null);
  const [wipeText, setWipeText] = useState("");
  const [wiping, startWipe] = useTransition();
  const router = useRouter();

  return (
    <div>
      <Block title="Names" desc="The two people this ledger tracks. Used on every page.">
        <form onSubmit={keepValues(saveNames)} className="max-w-md space-y-5" autoComplete="off" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <Field label="You" htmlFor="s-n1">
              <input id="s-n1" name="name_me" maxLength={MAX_NAME} defaultValue={names.me} className={inputCls} />
            </Field>
            <Field label="Second person" htmlFor="s-n2">
              <input id="s-n2" name="name_partner" maxLength={MAX_NAME} defaultValue={names.partner} className={inputCls} />
            </Field>
          </div>
          {s0 && !s0.ok && <p role="alert" className="rounded-[9px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">{s0.error}</p>}
          <button className={btn.primary} disabled={p0}>{p0 && <Loader2 size={14} className="spin" aria-hidden />}Save names</button>
        </form>
      </Block>

      <Block id="gold" title="Preferences" desc="Gold pricing, auto-lock and FD reminders. Indian gold costs more than the global price because of import duty: Ledger adds this premium, or uses your own rate.">
        <form onSubmit={keepValues(saveSettings)} className="max-w-md space-y-5" noValidate>
          <Field label="India premium over global spot (%)" htmlFor="s-prem" hint="About 6% today (import duty). GST isn't included.">
            <input id="s-prem" name="gold_premium_pct" inputMode="decimal" defaultValue={settings.gold_premium_pct} className={cx(inputCls, "num !w-32")} />
          </Field>
          <Field label="Manual 24K rate (₹ per 10 g)" htmlFor="s-ovr" optional hint="Use your jeweller's or IBJA's rate. Leave empty to use the premium above.">
            <input id="s-ovr" name="gold_override_inr_10g" inputMode="decimal" defaultValue={settings.gold_override_inr_10g} placeholder="Automatic" className={cx(inputCls, "num !w-48")} />
          </Field>
          <Field label="Lock after (minutes of no activity)" htmlFor="s-idle">
            <input id="s-idle" name="idle_lock_minutes" inputMode="numeric" defaultValue={settings.idle_lock_minutes} className={cx(inputCls, "num !w-32")} />
          </Field>
          <Field label="FD reminders (days before maturity)" htmlFor="s-alert" hint={demo ? "Desktop notifications in the version you run yourself. Off in this demo." : "Desktop notifications while Ledger is unlocked. They never show amounts."}>
            <input id="s-alert" name="alert_days" defaultValue={settings.alert_days} className={cx(inputCls, "num !w-48")} />
          </Field>
          {s1 && !s1.ok && <p role="alert" className="rounded-[9px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">{s1.error}</p>}
          <button className={btn.primary} disabled={p1}>{p1 && <Loader2 size={14} className="spin" aria-hidden />}Save</button>
        </form>
      </Block>

      <Block title="Passphrase" desc="Changing it re-encrypts the database. Old backups still open with the passphrase they were made with.">
        {oneClick ? (
          <p className="max-w-md text-[14px] leading-relaxed text-muted">This sample ledger is encrypted with a random passphrase that nobody has seen. To try changing one, lock the demo and choose &ldquo;Set your own passphrase&rdquo;.</p>
        ) : (
        <form ref={passForm} onSubmit={keepValues(changePass)} className="max-w-md space-y-4" noValidate>
          <Field label="Current passphrase" htmlFor="s-cur">
            <input id="s-cur" name="current" type="password" autoComplete="current-password" className={inputCls} />
          </Field>
          <Field label="New passphrase" htmlFor="s-new" hint="At least 12 characters. A few random words is easy to type and hard to guess.">
            <input id="s-new" name="next" type="password" autoComplete="new-password" className={inputCls} />
          </Field>
          <Field label="New passphrase again" htmlFor="s-conf">
            <input id="s-conf" name="confirm" type="password" autoComplete="new-password" className={inputCls} />
          </Field>
          {s2 && !s2.ok && <p role="alert" className="rounded-[9px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">{s2.error}</p>}
          <button className={btn.secondary} disabled={p2}>{p2 && <Loader2 size={14} className="spin" aria-hidden />}Change passphrase</button>
        </form>
        )}
      </Block>

      <Block title="Backup" desc="The backup file is the encrypted database. It's safe on an external drive or in cloud storage: it can't be opened without the passphrase.">
        <div className="flex flex-wrap gap-2">
          <a href="/api/backup" className={btn.primary}><Download size={15} aria-hidden /> Download backup</a>
        </div>
        {!demo && <details className="mt-6 max-w-md">
          <summary className="cursor-pointer text-[14px] font-medium text-ink-2 hover:text-ink">Restore from a backup…</summary>
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              startRestore(async () => {
                const r = await fetch("/api/backup", { method: "POST", body: fd });
                const j = await r.json();
                if (j.ok) window.location.href = "/unlock";
                else setRestoreErr(j.error ?? "Restore failed.");
              });
            }}
          >
            <p className="rounded-[9px] bg-warn-soft px-3.5 py-2.5 text-[13px] text-warn">Restoring replaces everything currently in Ledger with the backup.</p>
            <input name="file" type="file" accept=".ledgerbackup" required className="block w-full text-[14px] file:mr-3 file:h-9 file:rounded-[9px] file:border file:border-rule-strong file:bg-surface file:px-3 file:text-[14px] file:text-ink" />
            <Field label="Passphrase of that backup" htmlFor="s-rp">
              <input id="s-rp" name="passphrase" type="password" required className={inputCls} />
            </Field>
            {restoreErr && <p role="alert" className="rounded-[9px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">{restoreErr}</p>}
            <button className={btn.danger} disabled={restoring}>{restoring ? <Loader2 size={14} className="spin" aria-hidden /> : <Upload size={15} aria-hidden />} Restore</button>
          </form>
        </details>}
      </Block>

      <Block title="Demo data" desc="Made-up numbers for trying things out. Remove them before you enter real data.">
        {hasDemo ? <RemoveDemoButton /> : isEmpty ? <LoadDemoButton /> : <p className="text-[14px] text-muted">Demo data can only be loaded into an empty ledger.</p>}
      </Block>

      <Block title="Privacy check" desc={demo ? "This demo makes no outside requests: its prices are frozen samples. The version you run yourself fetches prices by ticker only, and lists every request here." : "Every request Ledger makes to the internet. Only ticker symbols and fund codes, never quantities or values."}>
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-medium text-gain"><ShieldCheck size={15} aria-hidden /> Last {outbound.length} outbound requests</div>
          {outbound.length === 0 ? (
            <p className="text-[13px] text-muted">None yet.</p>
          ) : (
            <pre className="mono max-h-56 overflow-auto whitespace-pre-wrap break-all text-[12px] leading-relaxed text-muted">{outbound.join("\n")}</pre>
          )}
        </Card>
      </Block>

      <Block title="Delete everything" desc="Removes every FD, holding, price and setting value from the database. The passphrase stays.">
        <div className="flex max-w-md flex-col gap-3 sm:flex-row">
          <input value={wipeText} onChange={(e) => setWipeText(e.target.value)} placeholder="Type DELETE EVERYTHING" aria-label="Type DELETE EVERYTHING to confirm" className={cx(inputCls, "flex-1")} />
          <button
            className={btn.danger}
            disabled={wipeText !== "DELETE EVERYTHING" || wiping}
            onClick={() =>
              startWipe(async () => {
                const r = await wipeAllAction(wipeText);
                if (r.ok) {
                  toast("All data deleted.");
                  setWipeText("");
                  router.refresh();
                } else toast(r.error, { tone: "error" });
              })
            }
          >
            Delete everything
          </button>
        </div>
      </Block>
    </div>
  );
}
