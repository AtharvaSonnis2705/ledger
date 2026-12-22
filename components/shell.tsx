"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Coins,
  DollarSign,
  Eye,
  EyeOff,
  IndianRupee,
  Landmark,
  LayoutDashboard,
  Lock,
  MoreHorizontal,
  PieChart,
  RefreshCw,
  Search,
  Settings,
  Target,
  Upload,
  Wallet,
  Check,
  CornerDownLeft,
} from "lucide-react";
import { lockAction, refreshAction } from "@/app/actions";
import { useDisplay, useNames } from "./display";
import { label } from "@/lib/people";
import { toast } from "./toast";
import { cx, Kbd } from "./ui";
import type { OwnerFilter } from "@/lib/types";

export const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard, key: "o" },
  { href: "/fds", label: "Fixed deposits", short: "FDs", icon: Landmark, key: "f" },
  { href: "/india", label: "India", icon: IndianRupee, key: "i" },
  { href: "/us", label: "US", icon: DollarSign, key: "u" },
  { href: "/portfolio", label: "Portfolio", icon: PieChart, key: "p" },
  { href: "/gold", label: "Gold", icon: Coins, key: "g" },
  { href: "/plan", label: "Plan", icon: Target, key: "l" },
  { href: "/cash", label: "Cash & property", icon: Wallet, key: "c" },
  { href: "/import", label: "Import", icon: Upload, key: "m" },
  { href: "/settings", label: "Settings", icon: Settings, key: "s" },
] as const;

function useOwner(): OwnerFilter {
  const sp = useSearchParams();
  const o = sp.get("owner");
  return o === "me" || o === "partner" ? o : "family";
}

function withOwner(href: string, owner: OwnerFilter) {
  return owner === "family" ? href : `${href}?owner=${owner}`;
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 22 22" aria-hidden className="shrink-0 text-accent">
      <rect x="1" y="1" width="20" height="20" rx="6" fill="currentColor" />
      <path d="M7 6v10h8" stroke="var(--accent-ink)" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const owner = useOwner();
  return (
    <aside className="sticky top-0 hidden h-dvh w-[68px] shrink-0 flex-col border-r border-rule px-3 py-5 md:flex lg:w-[232px]">
      <Link href={withOwner("/", owner)} className="mb-7 flex items-center gap-2.5 px-3">
        <Mark />
        <span className="hidden text-[15px] font-semibold tracking-[-0.01em] lg:inline">Ledger</span>
      </Link>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
        {NAV.map((n, i) => {
          const active = isActive(pathname, n.href);
          const Icon = n.icon;
          return (
            <div key={n.href}>
              {i === 7 && <div className="mx-3 my-3 h-px bg-rule" />}
              <Link
                href={withOwner(n.href, owner)}
                aria-current={active ? "page" : undefined}
                title={n.label}
                aria-label={n.label}
                className={cx(
                  "group flex h-9 items-center gap-3 rounded-[8px] px-3 text-[14px] transition-colors duration-150",
                  active ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2/70 hover:text-ink",
                )}
              >
                <Icon size={16} strokeWidth={active ? 2.2 : 1.8} className={cx("shrink-0", active ? "text-accent" : "text-faint group-hover:text-muted")} aria-hidden />
                <span className="hidden lg:inline">{n.label}</span>
              </Link>
            </div>
          );
        })}
      </nav>
      <button
        onClick={() => window.dispatchEvent(new Event("ledger:palette"))}
        className="flex h-9 items-center gap-2 rounded-[8px] border border-rule px-3 text-[13px] text-muted transition-colors hover:border-rule-strong hover:text-ink lg:mx-1"
        aria-label="Jump to (⌘K)"
        title="Jump to (⌘K)"
      >
        <Search size={14} className="shrink-0" aria-hidden />
        <span className="hidden flex-1 text-left lg:inline">Jump to…</span>
        <span className="hidden lg:inline"><Kbd>⌘K</Kbd></span>
      </button>
    </aside>
  );
}

export function OwnerSwitch({ compact = false }: { compact?: boolean }) {
  const names = useNames();
  const owner = useOwner();
  const pathname = usePathname();
  const router = useRouter();
  const sp = useSearchParams();
  const opts: OwnerFilter[] = ["family", "me", "partner"];
  const idx = opts.indexOf(owner);
  const go = (o: OwnerFilter) => {
    const p = new URLSearchParams(sp.toString());
    if (o === "family") p.delete("owner");
    else p.set("owner", o);
    const q = p.toString();
    router.push(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };
  return (
    <div role="radiogroup" aria-label="Whose money" className={cx("relative grid grid-cols-3 rounded-[10px] bg-surface-2 p-[3px]", compact ? "w-[222px]" : "w-[240px]")}>
      <span
        aria-hidden
        className="absolute inset-y-[3px] left-[3px] rounded-[7px] border border-rule bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.06)] transition-transform duration-200 ease-[var(--ease-out-soft)]"
        style={{ width: `calc((100% - 6px) / 3)`, transform: `translateX(${idx * 100}%)` }}
      />
      {opts.map((o) => (
        <button
          key={o}
          role="radio"
          aria-checked={owner === o}
          onClick={() => go(o)}
          className={cx("relative z-10 h-8 rounded-[7px] text-[13px] font-medium transition-colors duration-150", owner === o ? "text-ink" : "text-muted hover:text-ink")}
        >
          <span className="block truncate px-1.5">{label(names, o)}</span>
        </button>
      ))}
    </div>
  );
}

function CcySwitch() {
  const { ccy, setCcy } = useDisplay();
  return (
    <div role="radiogroup" aria-label="Display currency" className="relative grid grid-cols-2 rounded-[10px] bg-surface-2 p-[3px]">
      <span
        aria-hidden
        className="absolute inset-y-[3px] left-[3px] w-[calc((100%-6px)/2)] rounded-[7px] border border-rule bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.06)] transition-transform duration-200 ease-[var(--ease-out-soft)]"
        style={{ transform: ccy === "USD" ? "translateX(100%)" : "none" }}
      />
      {(["INR", "USD"] as const).map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={ccy === c}
          onClick={() => setCcy(c)}
          title={c === "INR" ? "Show amounts in rupees" : "Show amounts in dollars"}
          aria-label={c === "INR" ? "Rupees" : "Dollars"}
          className={cx("relative z-10 h-8 w-9 rounded-[7px] text-[14px] font-medium transition-colors", ccy === c ? "text-ink" : "text-muted hover:text-ink")}
        >
          {c === "INR" ? "₹" : "$"}
        </button>
      ))}
    </div>
  );
}

export function useRefresh() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [doneAt, setDoneAt] = useState(0);
  const run = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    const r = await refreshAction();
    setBusy(false);
    if (r.ok) {
      setDoneAt(Date.now());
      toast(r.message ?? "Prices updated.", { tone: r.failed?.length ? "info" : "ok" });
      router.refresh();
    } else toast(r.error, { tone: "error" });
  }, [busy, router]);
  return { run, busy, justDone: Date.now() - doneAt < 2500 };
}

function formatAsOf(iso: string | null) {
  if (!iso) return "Prices not fetched yet";
  const d = new Date(iso.replace(" ", "T") + "Z");
  const day = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
  const time = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return `Prices as of ${day}, ${time}`;
}

export function Header({ asOf, stale }: { asOf: string | null; stale: boolean }) {
  const { hide, toggleHide } = useDisplay();
  const { run, busy, justDone } = useRefresh();
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-bg/75">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4 md:h-16 md:px-8 xl:px-10">
        <Link href="/" className="mr-1 md:hidden" aria-label="Ledger home">
          <Mark />
        </Link>
        <OwnerSwitch compact />
        <div className="flex-1" />
        <button
          onClick={run}
          disabled={busy}
          className={cx(
            "hidden h-9 items-center gap-2 rounded-[9px] px-2.5 text-[13px] transition-colors hover:bg-surface-2 lg:inline-flex",
            stale ? "text-warn" : "text-muted hover:text-ink",
          )}
          title="Fetch end-of-day prices now (sends only ticker symbols)"
          aria-live="polite"
        >
          {justDone ? <Check size={14} className="text-gain" aria-hidden /> : <RefreshCw size={14} className={busy ? "spin" : ""} aria-hidden />}
          <span className="tnum">{busy ? "Fetching prices…" : justDone ? "Updated" : formatAsOf(asOf)}</span>
          {stale && !busy && !justDone && <span className="rounded bg-warn-soft px-1.5 py-0.5 text-[11px] font-medium">stale</span>}
        </button>
        <button onClick={run} disabled={busy} className="grid size-9 place-items-center rounded-[9px] text-muted hover:bg-surface-2 hover:text-ink lg:hidden" aria-label="Refresh prices">
          <RefreshCw size={16} className={busy ? "spin" : ""} />
        </button>
        <div className="hidden sm:block">
          <CcySwitch />
        </div>
        <button
          onClick={toggleHide}
          className="grid size-9 place-items-center rounded-[9px] text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          aria-pressed={hide}
          aria-label={hide ? "Show amounts (H)" : "Hide amounts (H)"}
          title={hide ? "Show amounts (H)" : "Hide amounts (H)"}
        >
          {hide ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
        <form action={lockAction} className="hidden md:block">
          <button className="grid size-9 place-items-center rounded-[9px] text-muted transition-colors hover:bg-surface-2 hover:text-ink" aria-label="Lock (L)" title="Lock (L)">
            <Lock size={16} />
          </button>
        </form>
      </div>
    </header>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const owner = useOwner();
  const [more, setMore] = useState(false);
  const { ccy, setCcy } = useDisplay();
  const primary = NAV.slice(0, 4);
  const rest = NAV.slice(4);
  const moreActive = rest.some((n) => isActive(pathname, n.href));
  return (
    <>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
        <div className="grid grid-cols-5">
          {primary.map((n) => {
            const active = isActive(pathname, n.href);
            const Icon = n.icon;
            return (
              <Link key={n.href} href={withOwner(n.href, owner)} aria-current={active ? "page" : undefined} className={cx("flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium", active ? "text-accent" : "text-muted")}>
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden />
                {"short" in n ? n.short : n.label}
              </Link>
            );
          })}
          <button onClick={() => setMore(true)} className={cx("flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium", moreActive ? "text-accent" : "text-muted")} aria-haspopup="dialog">
            <MoreHorizontal size={20} aria-hidden />
            More
          </button>
        </div>
      </nav>
      <Dialog.Root open={more} onOpenChange={setMore}>
        <Dialog.Portal>
          <Dialog.Overlay className="sheet-overlay fixed inset-0 z-50 bg-[rgb(17_17_16/0.32)]" />
          <Dialog.Content className="sheet-panel fixed inset-x-0 bottom-0 z-50 rounded-t-[16px] border border-rule bg-surface px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 outline-none">
            <Dialog.Title className="sr-only">More pages</Dialog.Title>
            <Dialog.Description className="sr-only">Other sections and settings</Dialog.Description>
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-rule-strong" aria-hidden />
            <div className="grid grid-cols-3 gap-1">
              {rest.map((n) => {
                const Icon = n.icon;
                const active = isActive(pathname, n.href);
                return (
                  <Link key={n.href} href={withOwner(n.href, owner)} onClick={() => setMore(false)} className={cx("flex h-20 flex-col items-center justify-center gap-1.5 rounded-[12px] text-[12px] font-medium", active ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-surface-2")}>
                    <Icon size={20} aria-hidden />
                    {n.label}
                  </Link>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-rule px-2 pt-3">
              <div className="flex items-center gap-2 text-[13px] text-muted">
                Show in
                <div className="grid grid-cols-2 rounded-[9px] bg-surface-2 p-[3px]">
                  {(["INR", "USD"] as const).map((c) => (
                    <button key={c} onClick={() => setCcy(c)} aria-pressed={ccy === c} className={cx("h-8 w-10 rounded-[7px] text-[14px] font-medium", ccy === c ? "bg-surface text-ink shadow-sm" : "text-muted")}>
                      {c === "INR" ? "₹" : "$"}
                    </button>
                  ))}
                </div>
              </div>
              <form action={lockAction}>
                <button className="inline-flex h-9 items-center gap-2 rounded-[9px] border border-rule-strong px-3 text-[14px] font-medium">
                  <Lock size={15} aria-hidden /> Lock
                </button>
              </form>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  href?: string;
  run?: string; // named command
  keywords?: string;
}

export function CommandPalette({ holdings }: { holdings: { symbol: string; name: string; page: string }[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const router = useRouter();
  const owner = useOwner();
  const { toggleHide, ccy, setCcy } = useDisplay();
  const { run: refresh } = useRefresh();
  const lockForm = useRef<HTMLFormElement>(null);
  const [, startTransition] = useTransition();

  const items: PaletteItem[] = useMemo(
    () => [
      ...NAV.map((n) => ({ id: `nav-${n.href}`, label: n.label, hint: `G ${n.key.toUpperCase()}`, href: n.href, keywords: "go page" })),
      { id: "add-fd", label: "Add an FD", href: "/fds?add=1", keywords: "new fixed deposit" },
      { id: "add-trade", label: "Add a stock, fund or US holding", href: "/india?add=1", keywords: "new buy sell trade" },
      { id: "add-gold", label: "Add gold", href: "/gold?add=1", keywords: "new" },
      { id: "goal", label: "Goal calculator", href: "/plan", keywords: "compounding how long" },
      { id: "refresh", label: "Refresh prices", run: "refresh", keywords: "update fetch" },
      { id: "hide", label: "Hide / show amounts", hint: "H", run: "hide", keywords: "privacy blur" },
      { id: "ccy", label: `Show amounts in ${ccy === "INR" ? "dollars" : "rupees"}`, run: "ccy", keywords: "currency usd inr" },
      { id: "lock", label: "Lock Ledger", hint: "L", run: "lock", keywords: "logout" },
      ...holdings.map((h) => ({ id: `h-${h.page}-${h.symbol}`, label: h.name, hint: h.symbol, href: `${h.page}?q=${encodeURIComponent(h.symbol)}`, keywords: h.symbol })),
    ],
    [holdings, ccy],
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items.slice(0, 14);
    return items.filter((i) => `${i.label} ${i.hint ?? ""} ${i.keywords ?? ""}`.toLowerCase().includes(s)).slice(0, 20);
  }, [q, items]);

  const exec = useCallback(
    (item: PaletteItem) => {
      setOpen(false);
      if (item.href) {
        const [path, query] = item.href.split("?");
        const p = new URLSearchParams(query);
        if (owner !== "family") p.set("owner", owner);
        const qs = p.toString();
        startTransition(() => router.push(qs ? `${path}?${qs}` : path));
      } else if (item.run === "hide") toggleHide();
      else if (item.run === "ccy") setCcy(ccy === "INR" ? "USD" : "INR");
      else if (item.run === "refresh") void refresh();
      else if (item.run === "lock") lockForm.current?.requestSubmit();
    },
    [owner, router, toggleHide, setCcy, ccy, refresh],
  );

  // Global keyboard shortcuts.
  useEffect(() => {
    let gPending = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("[role=dialog]")) return;
      const k = e.key.toLowerCase();
      if (Date.now() - gPending < 1200) {
        gPending = 0;
        const n = NAV.find((x) => x.key === k);
        if (n) {
          e.preventDefault();
          router.push(withOwner(n.href, owner));
        }
        return;
      }
      if (k === "g") gPending = Date.now();
      else if (k === "h") toggleHide();
      else if (k === "l") lockForm.current?.requestSubmit();
      else if (k === "n") window.dispatchEvent(new Event("ledger:add"));
      else if (k === "/") {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("ledger:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("ledger:palette", onOpen);
    };
  }, [router, owner, toggleHide]);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  return (
    <>
      <form ref={lockForm} action={lockAction} className="hidden" />
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="sheet-overlay fixed inset-0 z-50 bg-[rgb(17_17_16/0.28)]" />
          <Dialog.Content className="fade-up fixed left-1/2 top-[12vh] z-50 w-[calc(100%-32px)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-[14px] border border-rule bg-surface shadow-[var(--shadow-pop)] outline-none">
            <Dialog.Title className="sr-only">Jump to</Dialog.Title>
            <Dialog.Description className="sr-only">Search pages, holdings and commands</Dialog.Description>
            <div className="flex items-center gap-3 border-b border-rule px-4">
              <Search size={16} className="text-faint" aria-hidden />
              <input
                autoFocus
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSel(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSel((s) => Math.min(filtered.length - 1, s + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSel((s) => Math.max(0, s - 1));
                  } else if (e.key === "Enter" && filtered[sel]) {
                    e.preventDefault();
                    exec(filtered[sel]);
                  }
                }}
                placeholder="Search pages, holdings, commands…"
                className="h-13 flex-1 bg-transparent py-4 text-[15px] outline-none placeholder:text-faint focus-visible:outline-none"
                role="combobox"
                aria-expanded
                aria-controls="palette-list"
                aria-activedescendant={filtered[sel] ? `pi-${filtered[sel].id}` : undefined}
              />
            </div>
            <ul id="palette-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">
              {filtered.length === 0 && <li className="px-3 py-6 text-center text-[14px] text-muted">Nothing matches “{q}”.</li>}
              {filtered.map((it, i) => (
                <li
                  key={it.id}
                  id={`pi-${it.id}`}
                  role="option"
                  aria-selected={i === sel}
                  onMouseMove={() => setSel(i)}
                  onClick={() => exec(it)}
                  className={cx("flex h-10 cursor-pointer items-center justify-between gap-3 rounded-[8px] px-3 text-[14px]", i === sel ? "bg-surface-2 text-ink" : "text-ink-2")}
                >
                  <span className="truncate">{it.label}</span>
                  <span className="flex items-center gap-2 text-[12px] text-faint">
                    {it.hint}
                    {i === sel && <CornerDownLeft size={13} aria-hidden />}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-2.5 text-[12px] text-faint">
              <span className="flex items-center gap-1.5"><Kbd>G</Kbd> then a letter to jump</span>
              <span className="flex items-center gap-1.5"><Kbd>N</Kbd> add</span>
              <span className="flex items-center gap-1.5"><Kbd>H</Kbd> hide amounts</span>
              <span className="flex items-center gap-1.5"><Kbd>L</Kbd> lock</span>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/** Locks after inactivity and keeps the server session alive while you're active. */
export function IdleWatcher({ idleMs }: { idleMs: number }) {
  const last = useRef(Date.now());
  const lockForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const bump = () => (last.current = Date.now());
    const evs = ["pointermove", "keydown", "scroll", "touchstart", "click"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const ping = async () => {
      try {
        const r = await fetch("/api/ping", { cache: "no-store" });
        if (r.status === 401) window.location.href = "/unlock";
      } catch {
        /* server down */
      }
    };
    const t = setInterval(() => {
      const idle = Date.now() - last.current;
      if (idle > idleMs) lockForm.current?.requestSubmit();
      else if (idle < 70_000) void ping();
    }, 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void ping();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [idleMs]);
  return <form ref={lockForm} action={lockAction} className="hidden" />;
}
