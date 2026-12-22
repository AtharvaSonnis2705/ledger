"use client";
// Minimal toast system: confirmations, errors, and undo.
import { useEffect, useState } from "react";
import { Check, X, AlertCircle } from "lucide-react";

type Tone = "ok" | "error" | "info";
interface ToastItem {
  id: number;
  message: string;
  tone: Tone;
  action?: { label: string; run: () => void };
}

let listeners: ((t: ToastItem[]) => void)[] = [];
let items: ToastItem[] = [];
let nextId = 1;

function emit() {
  for (const l of listeners) l(items);
}

export function toast(message: string, opts: { tone?: Tone; action?: ToastItem["action"]; ms?: number } = {}) {
  const t: ToastItem = { id: nextId++, message, tone: opts.tone ?? "ok", action: opts.action };
  items = [...items.slice(-2), t];
  emit();
  setTimeout(() => dismiss(t.id), opts.ms ?? (opts.action ? 6000 : 3200));
}

function dismiss(id: number) {
  items = items.filter((i) => i.id !== id);
  emit();
}

export function Toaster() {
  const [list, setList] = useState<ToastItem[]>([]);
  useEffect(() => {
    listeners.push(setList);
    return () => {
      listeners = listeners.filter((l) => l !== setList);
    };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[84px] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end md:pr-6">
      {list.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className="fade-up pointer-events-auto flex max-w-[420px] items-center gap-3 rounded-[10px] border border-rule bg-surface py-2.5 pl-3 pr-2 text-[14px] shadow-[var(--shadow-pop)]"
        >
          {t.tone === "ok" && <Check size={16} className="shrink-0 text-gain" aria-hidden />}
          {t.tone === "error" && <AlertCircle size={16} className="shrink-0 text-loss" aria-hidden />}
          <span className="min-w-0 flex-1">{t.message}</span>
          {t.action && (
            <button
              className="rounded-md px-2 py-1 text-[13px] font-medium text-accent hover:bg-accent-soft"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button aria-label="Dismiss" className="grid size-7 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-ink" onClick={() => dismiss(t.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
