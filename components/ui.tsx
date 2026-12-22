// Small, dependency-free building blocks. Server-safe unless noted.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { OwnerFilter } from "@/lib/types";

/** Next-aware removal of ?add=1 once an add sheet closes, so a later refresh can't reopen it. */
export function addParamCleaner(router: { replace: (href: string, o?: { scroll?: boolean }) => void }) {
  return () => {
    const u = new URL(window.location.href);
    if (!u.searchParams.has("add")) return;
    u.searchParams.delete("add");
    router.replace(u.pathname + (u.search || ""), { scroll: false });
  };
}

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] md:text-[26px]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[14px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children, className = "", id }: { title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={cx("mt-12 md:mt-14", className)} id={id} aria-labelledby={title && id ? `${id}-h` : undefined}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && (
              <h2 id={id ? `${id}-h` : undefined} className="text-[15px] font-semibold tracking-[-0.01em]">
                {title}
              </h2>
            )}
            {description && <p className="mt-1 text-[13px] text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Card({ children, className = "", as: As = "div", ...rest }: { children: ReactNode; className?: string; as?: "div" | "section" | "article" } & ComponentProps<"div">) {
  return (
    <As className={cx("rounded-[12px] border border-rule bg-surface", className)} {...rest}>
      {children}
    </As>
  );
}

export function Stat({ label, children, sub, className = "" }: { label: ReactNode; children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cx("min-w-0", className)}>
      <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">{label}</div>
      <div className="mt-1.5 truncate text-[20px] font-medium leading-tight tracking-[-0.01em]">{children}</div>
      {sub && <div className="mt-1 text-[13px] text-muted">{sub}</div>}
    </div>
  );
}

export { OwnerTag } from "./owner-tag";

export function Badge({ children, tone = "neutral", className = "", title }: { children: ReactNode; tone?: "neutral" | "gain" | "loss" | "warn" | "accent"; className?: string; title?: string }) {
  const tones = {
    neutral: "bg-surface-2 text-ink-2",
    gain: "bg-gain-soft text-gain",
    loss: "bg-loss-soft text-loss",
    warn: "bg-warn-soft text-warn",
    accent: "bg-accent-soft text-accent",
  };
  return (
    <span title={title} className={cx("inline-flex h-[20px] items-center whitespace-nowrap rounded-[5px] px-1.5 text-[11px] font-medium leading-none", tones[tone], className)}>
      {children}
    </span>
  );
}

const btnBase =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] text-[14px] font-medium transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50";
export const btn = {
  primary: `${btnBase} h-9 px-3.5 bg-accent text-accent-ink hover:bg-accent-hover`,
  secondary: `${btnBase} h-9 px-3.5 border border-rule-strong bg-surface text-ink hover:border-faint hover:bg-surface-2`,
  ghost: `${btnBase} h-9 px-3 text-ink-2 hover:bg-surface-2 hover:text-ink`,
  danger: `${btnBase} h-9 px-3.5 border border-rule-strong bg-surface text-loss hover:bg-loss-soft hover:border-loss/40`,
  icon: `${btnBase} size-9 text-muted hover:bg-surface-2 hover:text-ink`,
};

export function LinkButton({ href, children, variant = "secondary", className = "" }: { href: string; children: ReactNode; variant?: keyof typeof btn; className?: string }) {
  return (
    <Link href={href} className={cx(btn[variant], className)}>
      {children}
    </Link>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-rule-strong px-6 py-10 md:items-center md:text-center">
      {icon && <div className="text-faint">{icon}</div>}
      <div>
        <p className="text-[15px] font-medium">{title}</p>
        {body && <p className="mt-1 max-w-md text-[14px] text-muted">{body}</p>}
      </div>
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-rule-strong bg-surface px-1 font-sans text-[11px] text-muted">{children}</kbd>;
}

export function ProgressBar({ value, tone = "accent", label }: { value: number; tone?: "accent" | "warn" | "gain"; label?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  const color = tone === "warn" ? "var(--warn)" : tone === "gain" ? "var(--gain)" : "var(--accent)";
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

export function ownerHref(path: string, owner: OwnerFilter, extra?: Record<string, string>) {
  const p = new URLSearchParams(extra);
  if (owner !== "family") p.set("owner", owner);
  const q = p.toString();
  return q ? `${path}?${q}` : path;
}

export function parseOwner(v: string | string[] | undefined): OwnerFilter {
  return v === "me" || v === "partner" ? v : "family";
}
