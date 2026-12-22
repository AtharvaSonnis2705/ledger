"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { loadDemoAction, removeDemoAction, setIncludePropertyAction } from "@/app/actions";
import { toast } from "./toast";
import { btn, cx } from "./ui";

export function LoadDemoButton({ variant = "secondary" }: { variant?: keyof typeof btn }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      className={btn[variant]}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await loadDemoAction();
          if (r.ok) {
            toast("Demo data loaded. Every number is made up.");
            router.refresh();
          } else toast(r.error, { tone: "error" });
        })
      }
    >
      {pending && <Loader2 size={14} className="spin" aria-hidden />}
      Explore with demo data
    </button>
  );
}

export function RemoveDemoButton() {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  if (!confirm)
    return (
      <button className={btn.secondary} onClick={() => setConfirm(true)}>
        Remove demo data
      </button>
    );
  return (
    <span className="inline-flex items-center gap-2">
      <span className="text-[13px] text-muted">Remove all demo rows?</span>
      <button
        className={btn.danger}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await removeDemoAction();
            setConfirm(false);
            if (r.ok) {
              toast(r.message ?? "Removed.");
              router.refresh();
            } else toast(r.error, { tone: "error" });
          })
        }
      >
        {pending && <Loader2 size={14} className="spin" aria-hidden />}
        Remove
      </button>
      <button className={btn.ghost} onClick={() => setConfirm(false)}>
        Cancel
      </button>
    </span>
  );
}

export function IncludePropertyToggle({ on }: { on: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label="Include property in net worth"
      title={on ? "Stop counting property in net worth" : "Count property in net worth"}
      disabled={pending}
      onClick={() =>
        start(async () => {
          await setIncludePropertyAction(!on);
          router.refresh();
        })
      }
      className="inline-flex items-center gap-2 text-[13px] text-muted transition-colors hover:text-ink"
    >
      <span className={cx("relative inline-block h-[18px] w-[30px] rounded-full transition-colors duration-200", on ? "bg-accent" : "bg-rule-strong")}>
        <span className={cx("absolute left-0 top-[2px] size-[14px] rounded-full bg-surface shadow-sm transition-transform duration-200", on ? "translate-x-[14px]" : "translate-x-[2px]")} />
      </span>
    </button>
  );
}
