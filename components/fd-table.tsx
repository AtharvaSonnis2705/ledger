"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CalendarDays, ChevronDown, MoreHorizontal, Pencil, Plus, Trash2, Undo2, CheckCircle2 } from "lucide-react";
import { deleteFdAction, setFdStatusAction } from "@/app/actions";
import { formatDate } from "@/lib/finance/dates";
import { formatPct } from "@/lib/finance/format";
import type { FDRow, OwnerFilter } from "@/lib/types";
import { Money, useNames } from "./display";
import { FdSheet, type FdDraft } from "./forms";
import { ConfirmDialog } from "./holdings-table";
import { toast } from "./toast";
import { addParamCleaner, Badge, btn, cx, OwnerTag, ProgressBar } from "./ui";

type Filter = "all" | string;

export function FdTable({ fds, owner, banks }: { fds: FDRow[]; owner: OwnerFilter; banks: string[] }) {
  const names = useNames();
  const sp = useSearchParams();
  const router = useRouter();
  const [draft, setDraft] = useState<FdDraft | null>(null);
  const [bank, setBank] = useState<Filter>("all");
  const [showClosed, setShowClosed] = useState(false);
  const [menu, setMenu] = useState<number | null>(null);
  const [del, setDel] = useState<FDRow | null>(null);
  const [pending, start] = useTransition();
  const [flashId, setFlashId] = useState<number | null>(null);

  const openedFromUrl = useRef(false);
  useEffect(() => {
    if (sp.get("add") === "1" && !openedFromUrl.current) {
      openedFromUrl.current = true;
      setDraft({ owner: owner === "family" ? undefined : owner });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);
  useEffect(() => {
    const on = () => setDraft({ owner: owner === "family" ? undefined : owner });
    window.addEventListener("ledger:add", on);
    return () => window.removeEventListener("ledger:add", on);
  }, [owner]);

  const list = useMemo(() => fds.filter((f) => bank === "all" || f.bank === bank), [fds, bank]);
  const active = list.filter((f) => f.status === "active" && !f.stats.isMatured);
  const matured = list.filter((f) => f.status === "active" && f.stats.isMatured);
  const closed = list.filter((f) => f.status === "withdrawn");
  const bankNames = [...new Set(fds.map((f) => f.bank))].sort();

  const setStatus = (f: FDRow, status: "active" | "withdrawn") =>
    start(async () => {
      const r = await setFdStatusAction(f.id, status);
      if (r.ok) {
        toast(status === "withdrawn" ? `${f.bank} FD marked as withdrawn.` : `${f.bank} FD is active again.`, {
          action: { label: "Undo", run: () => void setFdStatusAction(f.id, status === "withdrawn" ? "active" : "withdrawn").then(() => router.refresh()) },
        });
        setFlashId(f.id);
        router.refresh();
      } else toast(r.error, { tone: "error" });
    });

  useEffect(() => {
    if (menu === null) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [menu]);

  const remove = (f: FDRow) =>
    start(async () => {
      const r = await deleteFdAction(f.id);
      setDel(null);
      if (r.ok) {
        toast(`${f.bank} FD deleted.`);
        router.refresh();
      } else toast(r.error, { tone: "error" });
    });

  const edit = (f: FDRow) => setDraft({ id: f.id, owner: f.owner, bank: f.bank, label: f.label, principal: f.principal, ratePct: f.ratePct, startDate: f.startDate, maturityDate: f.maturityDate, notes: f.notes });

  const Menu = ({ f }: { f: FDRow }) => (
    <div className="relative">
      <button className={cx(btn.icon, "size-8")} aria-label={`Actions for ${f.bank} FD`} aria-haspopup="menu" aria-expanded={menu === f.id} onClick={() => setMenu(menu === f.id ? null : f.id)}>
        <MoreHorizontal size={16} />
      </button>
      {menu === f.id && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
          <div role="menu" className="fade-up absolute right-0 top-9 z-20 w-48 rounded-[10px] border border-rule bg-surface p-1 shadow-[var(--shadow-pop)]">
            <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink" onClick={() => { setMenu(null); edit(f); }}>
              <Pencil size={14} aria-hidden /> Edit
            </button>
            {f.status === "active" ? (
              <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink" onClick={() => { setMenu(null); setStatus(f, "withdrawn"); }}>
                <CheckCircle2 size={14} aria-hidden /> Mark withdrawn
              </button>
            ) : (
              <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink" onClick={() => { setMenu(null); setStatus(f, "active"); }}>
                <Undo2 size={14} aria-hidden /> Mark active
              </button>
            )}
            <div className="my-1 h-px bg-rule" />
            <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-loss hover:bg-loss-soft" onClick={() => { setMenu(null); setDel(f); }}>
              <Trash2 size={14} aria-hidden /> Delete
            </button>
          </div>
        </>
      )}
    </div>
  );

  const Row = ({ f }: { f: FDRow }) => {
    const soon = f.status === "active" && !f.stats.isMatured && f.stats.daysLeft <= 30;
    return (
      <tr className={cx("border-b border-rule transition-colors last:border-0 hover:bg-surface-2/60", flashId === f.id && "flash", f.status === "withdrawn" && "text-muted")}>
        <td className="py-3.5 pl-5 pr-3">
          <div className="flex items-center gap-2">
            <span className="max-w-[220px] truncate font-medium">{f.bank}</span>
            {owner === "family" && <OwnerTag owner={f.owner} />}
          </div>
          <div className="mt-0.5 text-[12px] text-muted">{f.label || "FD"}</div>
        </td>
        <td className="py-3.5 pr-3 text-right"><Money inr={f.principal} /></td>
        <td className="num py-3.5 pr-3 text-right">{formatPct(f.ratePct, { decimals: 2 })}</td>
        <td className="hidden py-3.5 pr-3 text-[13px] lg:table-cell">
          <span className="text-muted">{formatDate(f.startDate)}</span>
          <span className="mx-1.5 text-faint">→</span>
          <span>{formatDate(f.maturityDate)}</span>
        </td>
        <td className="w-[180px] py-3.5 pr-4">
          {f.status === "withdrawn" ? (
            <span className="text-[13px]">Withdrawn</span>
          ) : f.stats.isMatured ? (
            <Badge tone="warn">Matured {formatDate(f.maturityDate)}</Badge>
          ) : (
            <>
              <div className="mb-1.5 flex justify-between text-[12px]">
                <span className={cx("num", soon ? "font-medium text-warn" : "text-ink-2")}>{f.stats.daysLeft} days left</span>
                <span className="num text-faint lg:hidden">{formatDate(f.maturityDate)}</span>
              </div>
              <ProgressBar value={f.stats.pctComplete} tone={soon ? "warn" : "accent"} label={`${Math.round(f.stats.pctComplete * 100)}% of term done`} />
            </>
          )}
        </td>
        <td className="py-3.5 pr-3 text-right">
          <div className="font-medium"><Money inr={f.stats.maturityAmount} /></div>
          <div className="mt-0.5 text-[12px] text-gain">+<Money inr={f.stats.totalInterest} /></div>
        </td>
        <td className="hidden py-3.5 pr-3 text-right xl:table-cell">
          <Money inr={f.stats.interestToDate} className="text-ink-2" />
          <div className="mt-0.5 text-[12px] text-muted">earned so far</div>
        </td>
        <td className="py-3.5 pr-3 text-right"><Menu f={f} /></td>
      </tr>
    );
  };

  const Card = ({ f }: { f: FDRow }) => (
    <li className={cx("px-4 py-4", flashId === f.id && "flash")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{f.bank}</span>
            {owner === "family" && <OwnerTag owner={f.owner} />}
          </div>
          <div className="mt-0.5 text-[12px] text-muted">
            <Money inr={f.principal} /> at <span className="num">{formatPct(f.ratePct, { decimals: 2 })}</span>
          </div>
        </div>
        <div className="flex items-start gap-1">
          <div className="text-right">
            <div className="font-medium"><Money inr={f.stats.maturityAmount} /></div>
            <div className="text-[12px] text-gain">+<Money inr={f.stats.totalInterest} /></div>
          </div>
          <Menu f={f} />
        </div>
      </div>
      <div className="mt-3">
        {f.status === "withdrawn" ? (
          <span className="text-[13px] text-muted">Withdrawn</span>
        ) : f.stats.isMatured ? (
          <div className="flex items-center justify-between gap-2">
            <Badge tone="warn">Matured {formatDate(f.maturityDate)}</Badge>
            <button className={cx(btn.secondary, "h-8 text-[13px]")} onClick={() => setStatus(f, "withdrawn")}>Mark withdrawn</button>
          </div>
        ) : (
          <>
            <div className="mb-1.5 flex justify-between text-[12px]">
              <span className={cx("num", f.stats.daysLeft <= 30 ? "font-medium text-warn" : "text-ink-2")}>{f.stats.daysLeft} days left</span>
              <span className="text-muted">{formatDate(f.maturityDate)}</span>
            </div>
            <ProgressBar value={f.stats.pctComplete} tone={f.stats.daysLeft <= 30 ? "warn" : "accent"} />
          </>
        )}
      </div>
    </li>
  );

  const thead = (
    <thead>
      <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:whitespace-nowrap [&>th]:pb-3 [&>th]:pt-3.5 [&>th]:font-medium">
        <th className="pl-5">Bank</th>
        <th className="pr-3 text-right">Amount</th>
        <th className="pr-3 text-right">Rate</th>
        <th className="hidden pr-3 lg:table-cell">Term</th>
        <th className="pr-4">Time left</th>
        <th className="pr-3 text-right">At maturity</th>
        <th className="hidden pr-3 text-right xl:table-cell">Interest so far</th>
        <th className="w-12" />
      </tr>
    </thead>
  );

  const Group = ({ title, rows, note }: { title: string; rows: FDRow[]; note?: string }) =>
    rows.length === 0 ? null : (
      <div className="mt-8 first:mt-0">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</h3>
          <span className="num text-[12px] text-faint">{rows.length}</span>
          {note && <span className="text-[12px] text-muted">· {note}</span>}
        </div>
        <div className="hidden overflow-hidden rounded-[12px] border border-rule bg-surface md:block">
          <table className="w-full text-[14px] [&_td]:whitespace-nowrap">
            {thead}
            <tbody>{rows.map((f) => <Row key={f.id} f={f} />)}</tbody>
          </table>
        </div>
        <ul className="divide-y divide-rule overflow-hidden rounded-[12px] border border-rule bg-surface md:hidden">{rows.map((f) => <Card key={f.id} f={f} />)}</ul>
      </div>
    );

  return (
    <div>
      <div className="mb-6 flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:flex-none">
          <select value={bank} onChange={(e) => setBank(e.target.value)} aria-label="Filter by bank" className="h-9 w-full appearance-none rounded-[9px] border border-rule bg-surface pl-3 pr-8 text-[14px] outline-none hover:border-rule-strong focus:border-accent sm:w-auto">
            <option value="all">All banks</option>
            {bankNames.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        </div>
        <div className="hidden flex-1 sm:block" />
        <a href="/api/ics" className={btn.ghost} title="Add maturity dates to Apple Calendar. Only bank names, never amounts.">
          <CalendarDays size={15} aria-hidden /> <span className="hidden sm:inline">Add to calendar</span>
        </a>
        <button className={btn.primary} onClick={() => setDraft({ owner: owner === "family" ? undefined : owner })}>
          <Plus size={15} aria-hidden /> Add FD <span className="hidden text-accent-ink/70 sm:inline">N</span>
        </button>
      </div>

      {fds.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-rule-strong px-6 py-10 md:items-center md:text-center">
          <p className="text-[15px] font-medium">No FDs yet</p>
          <p className="max-w-md text-[14px] text-muted">Add each FD with its amount, rate and dates. Ledger works out the maturity amount and interest per financial year.</p>
          <button className={btn.primary} onClick={() => setDraft({ owner: owner === "family" ? undefined : owner })}>
            <Plus size={15} aria-hidden /> Add your first FD
          </button>
        </div>
      ) : (
        <>
          <Group title="Matured" rows={matured} note="Money is waiting. Mark withdrawn once you've moved it." />
          <Group title="Active" rows={active} />
          {closed.length > 0 && (
            <div className="mt-8">
              <button className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink" onClick={() => setShowClosed((s) => !s)} aria-expanded={showClosed}>
                <ChevronDown size={14} className={cx("transition-transform", showClosed && "rotate-180")} aria-hidden />
                {showClosed ? "Hide" : "Show"} {closed.length} withdrawn
              </button>
              {showClosed && <Group title="Withdrawn" rows={closed} />}
            </div>
          )}
          {list.length === 0 && <p className="py-8 text-center text-[14px] text-muted">No FDs at {bank}.</p>}
        </>
      )}

      <FdSheet open={!!draft} onOpenChange={(o) => { if (!o) { setDraft(null); addParamCleaner(router)(); } }} draft={draft} banks={banks} />
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Delete this FD?"
        body={del ? `${del.bank}, ${names[del.owner]}. This removes it from every total and the interest history. If it simply matured, “Mark withdrawn” keeps the history.` : ""}
        confirmLabel="Delete"
        pending={pending}
        onConfirm={() => del && remove(del)}
      />
    </div>
  );
}
