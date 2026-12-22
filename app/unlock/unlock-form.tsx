"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { unlockAction } from "../actions";

export function UnlockForm({ setup }: { setup: boolean }) {
  const [state, formAction, pending] = useActionState(unlockAction, {} as { error?: string; retryInMs?: number });
  const [show, setShow] = useState(false);
  const [pass, setPass] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state?.error) {
      ref.current?.select();
    }
  }, [state]);

  const strength = setup ? scorePassphrase(pass) : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
      className="mt-8 space-y-4"
      noValidate
    >
      <div>
        <label htmlFor="passphrase" className="mb-1.5 block text-[13px] font-medium text-ink-2">
          {setup ? "New passphrase" : "Passphrase"}
        </label>
        <div className="relative">
          <input
            ref={ref}
            id="passphrase"
            name="passphrase"
            type={show ? "text" : "password"}
            autoComplete={setup ? "new-password" : "current-password"}
            autoFocus
            required
            minLength={setup ? 12 : undefined}
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            aria-invalid={!!state?.error}
            aria-describedby={state?.error ? "unlock-error" : setup ? "strength" : undefined}
            className="h-12 w-full rounded-[10px] border border-rule-strong bg-surface px-4 pr-12 text-[15px] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-faint hover:border-faint focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            aria-label={show ? "Hide passphrase" : "Show passphrase"}
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        {setup && strength && (
          <div id="strength" className="mt-2 flex items-center gap-2" aria-live="polite">
            <div className="flex flex-1 gap-1" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="h-1 flex-1 rounded-full transition-colors duration-200" style={{ background: i < strength.level ? strength.color : "var(--rule)" }} />
              ))}
            </div>
            <span className="w-24 text-right text-[12px] text-muted">{strength.label}</span>
          </div>
        )}
      </div>

      {setup && (
        <div>
          <label htmlFor="confirm" className="mb-1.5 block text-[13px] font-medium text-ink-2">
            Type it again
          </label>
          <input
            id="confirm"
            name="confirm"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            className="h-12 w-full rounded-[10px] border border-rule-strong bg-surface px-4 text-[15px] outline-none transition-[border-color,box-shadow] duration-150 hover:border-faint focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]"
          />
        </div>
      )}

      {state?.error && (
        <p id="unlock-error" role="alert" className="fade-up rounded-[10px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || (setup && pass.length < 12)}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-accent text-[15px] font-medium text-accent-ink transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending && <Loader2 size={16} className="spin" aria-hidden />}
        {pending ? (setup ? "Encrypting…" : "Unlocking…") : setup ? "Create encrypted ledger" : "Unlock"}
      </button>
    </form>
  );
}

function scorePassphrase(p: string): { level: number; label: string; color: string } {
  if (!p) return { level: 0, label: "", color: "var(--rule)" };
  if (p.length < 12) return { level: 1, label: `${12 - p.length} more`, color: "var(--loss)" };
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/, /\s/].filter((r) => r.test(p)).length;
  const score = (p.length >= 16 ? 2 : 1) + (variety >= 3 ? 1 : 0) + (p.length >= 24 ? 1 : 0);
  const level = Math.min(4, Math.max(2, score));
  return level >= 4
    ? { level, label: "Strong", color: "var(--gain)" }
    : level === 3
      ? { level, label: "Good", color: "var(--accent)" }
      : { level, label: "Okay", color: "var(--warn)" };
}
