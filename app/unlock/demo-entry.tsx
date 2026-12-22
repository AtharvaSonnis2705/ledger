"use client";
// First screen of the public demo: one click in, or set a passphrase to see the encryption work.
import { startTransition, useActionState, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { LedgerMark } from "@/components/ledger-mark";
import { startDemoAction } from "../actions";
import { UnlockForm } from "./unlock-form";

export function DemoEntry({ sourceUrl }: { sourceUrl?: string }) {
  const [state, start, pending] = useActionState(startDemoAction, {} as { error?: string });
  const [own, setOwn] = useState(false);
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex flex-col px-5 py-8 sm:px-10 lg:px-14 lg:py-12 xl:px-20">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <LedgerMark />
            <span className="text-[15px] font-medium tracking-tight">Ledger</span>
          </div>
          {sourceUrl && (
            <a href={sourceUrl} rel="noopener noreferrer" className="text-[14px] font-medium text-muted underline-offset-4 transition-colors hover:text-ink hover:underline">
              Source code
            </a>
          )}
        </div>

        <div className="fade-up my-auto max-w-[440px] py-14">
          <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] sm:text-[42px]">A net worth tracker that keeps its data encrypted</h1>
          <p className="mt-5 text-[16px] leading-relaxed text-ink-2">
            Fixed deposits, Indian and US stocks, funds and gold for two people, in rupees and dollars. This demo opens with made-up numbers.
          </p>

          {own ? (
            <div className="mt-2">
              <UnlockForm setup />
              <button onClick={() => setOwn(false)} className="mt-5 text-[14px] font-medium text-muted underline-offset-4 hover:text-ink hover:underline">
                Back to the one-click demo
              </button>
            </div>
          ) : (
            <div className="mt-9">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                <button
                  onClick={() => startTransition(() => start())}
                  disabled={pending}
                  className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-accent px-5 text-[15px] font-medium text-accent-ink transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:opacity-60"
                >
                  {pending ? "Encrypting a ledger…" : "Try the demo"}
                  {pending ? <Loader2 size={16} className="spin" aria-hidden /> : <ArrowRight size={16} aria-hidden />}
                </button>
                <button onClick={() => setOwn(true)} disabled={pending} className="text-[15px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
                  Set your own passphrase
                </button>
              </div>
              {state?.error && (
                <p role="alert" className="fade-up mt-5 rounded-[10px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">
                  {state.error}
                </p>
              )}
            </div>
          )}
        </div>

        <p className="max-w-[440px] text-[13px] leading-relaxed text-muted">
          You get your own encrypted database, separate from every other visitor&apos;s and deleted after an hour. While it&apos;s open, its key is in this server&apos;s memory, so please don&apos;t enter real financial data. The version you run yourself never leaves your computer.
        </p>
      </div>

      <div className="relative hidden overflow-hidden border-l border-rule bg-surface-2 lg:block" aria-hidden>
        <picture>
          <source srcSet="/demo/overview-dark.webp" media="(prefers-color-scheme: dark)" />
          <img src="/demo/overview-light.webp" alt="" width={1440} height={1000} className="absolute left-14 top-16 h-auto w-[1180px] max-w-none rounded-[14px] border border-rule-strong shadow-[var(--shadow-pop)]" />
        </picture>
      </div>
    </main>
  );
}
