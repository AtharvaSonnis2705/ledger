"use client";
// Friendly error screen. A locked ledger (auto-lock while the page was open) goes to unlock.
import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locked = /locked/i.test(error.message);
  useEffect(() => {
    if (locked) window.location.href = "/unlock";
  }, [locked]);
  if (locked) return <p className="py-20 text-center text-[14px] text-muted">Ledger locked itself. Taking you to unlock…</p>;
  return (
    <div className="mx-auto max-w-md py-20 text-center fade-up" role="alert">
      <AlertTriangle size={22} className="mx-auto text-warn" aria-hidden />
      <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.01em]">This page couldn&apos;t load</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Your data is safe: nothing was changed. Try again, and if it keeps happening, restart Ledger.
      </p>
      {error.digest && <p className="mono mt-3 text-[12px] text-faint">Ref {error.digest}</p>}
      <button onClick={reset} className="mt-6 inline-flex h-9 items-center gap-2 rounded-[9px] bg-accent px-3.5 text-[14px] font-medium text-accent-ink hover:bg-accent-hover">
        <RotateCcw size={15} aria-hidden /> Try again
      </button>
    </div>
  );
}
