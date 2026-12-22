"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ChevronDown, ChevronRight, ChevronUp, MoreHorizontal, Plus, Search, Trash2, X, ArrowLeftRight, Tag, Loader2 } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { deleteHoldingAction, setCostAction } from "@/app/actions";
import { todayIST } from "@/lib/finance/dates";
import { formatPct, formatQty } from "@/lib/finance/format";
import type { HoldingRow, OwnerFilter } from "@/lib/types";
import { Delta, Money, PctDelta, useDisplay, useMoney, useNames } from "./display";
import { Field, inputCls, TradeSheet, type TradeDraft } from "./forms";
import { Sheet } from "./sheet";
import { toast } from "./toast";
import { addParamCleaner, Badge, btn, cx, OwnerTag } from "./ui";

export type ShowIn = "native" | "INR" | "USD";
type SortKey = "name" | "value" | "pnl" | "day" | "xirr" | "weight";

function TermBadge({ row }: { row: HoldingRow }) {
  const t = row.term;
  if (t.kind === "LT") return <Badge tone="neutral" title="Every lot is long-term for tax">LT</Badge>;
  if (t.kind === "ST") return <Badge tone="neutral" title={`Short-term. Turns long-term in ${t.daysToLT} days`}>ST · {t.daysToLT}d</Badge>;
  if (t.kind === "Mixed") return <Badge tone="neutral" title={`Some lots are short-term. Next turns long-term in ${t.daysToLT} days`}>Mixed</Badge>;
  return null;
}

/** Money cell that respects the table's currency mode. */
function M({ row, v, showIn, short, sign, className, unit }: { row: HoldingRow; v: number; showIn: ShowIn; short?: boolean; sign?: boolean; className?: string; unit?: boolean }) {
  const { usdInr } = useDisplay();
  const as = showIn === "native" ? row.currency : showIn;
  // Per-share prices keep paise/cents when small; totals are whole numbers.
  const shown = as === row.currency ? v : as === "USD" ? v / usdInr : v * usdInr;
  const decimals = unit && Math.abs(shown) < 10000 ? 2 : 0;
  if (row.currency === "USD") return <Money usd={v} as={as} short={short} sign={sign} className={className} decimals={decimals} />;
  return <Money inr={v} as={as} short={short} sign={sign} className={className} decimals={decimals} />;
}

function XirrCell({ row, compact = false }: { row: HoldingRow; compact?: boolean }) {
  const fmt = useMoney();
  if (row.heldDays !== null && row.heldDays < 365 && row.xirr !== null)
    return (
      <span className="text-[13px] text-faint" title="Held under a year: an annualised return would exaggerate. See Profit % instead.">
        &lt;1 yr
      </span>
    );
  if (row.xirr === null)
    return (
      <span className="text-faint" title={row.missingDate ? "Add the purchase date to see the true yearly return" : "Not enough history yet"}>
        —
      </span>
    );
  const x = row.xirr * 100;
  const diff = x - row.benchmarkRatePct;
  const gapText =
    row.gap !== null
      ? `${row.gap >= 0 ? "Ahead of" : "Behind"} ${formatPct(row.benchmarkRatePct, { decimals: 0 })} a year by ${row.currency === "USD" ? fmt({ usd: Math.abs(row.gap), as: "USD" }) : fmt({ inr: Math.abs(row.gap), as: "INR" })}`
      : "";
  return (
    <span className="inline-flex flex-col items-end" title={gapText}>
      <span className="num">{formatPct(x)}</span>
      {!compact && (
        <span className="text-[12px]">
          <PctDelta pct={diff} /> <span className="text-faint">vs {formatPct(row.benchmarkRatePct, { decimals: 0 })}</span>
        </span>
      )}
    </span>
  );
}

export function HoldingsTable({
  rows,
  owner,
  showIn = "native",
  emptyTitle,
  emptyBody,
  addDraft,
  showClass = false,
}: {
  rows: HoldingRow[];
  owner: OwnerFilter;
  showIn?: ShowIn;
  emptyTitle: string;
  emptyBody?: string;
  addDraft: TradeDraft;
  showClass?: boolean;
}) {
  const names = useNames();
  const sp = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "value", dir: -1 });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [trade, setTrade] = useState<TradeDraft | null>(null);
  const [confirmDel, setConfirmDel] = useState<HoldingRow | null>(null);
  const [costRow, setCostRow] = useState<HoldingRow | null>(null);
  // A combined Family row covers two owners: set the cost on the owner whose part lacks one.
  const setCostFor = (r: HoldingRow) => setCostRow(r.split ? r.split.find((x) => x.costUnknown) ?? r : r);
  const [pending, start] = useTransition();
  const [menu, setMenu] = useState<string | null>(null);

  useEffect(() => {
    setQ(sp.get("q") ?? "");
  }, [sp]);

  // Escape closes an open row menu.
  useEffect(() => {
    if (!menu) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [menu]);

  // addDraft is a fresh object on every render: read it through a ref so effects run once.
  const addRef = useRef(addDraft);
  addRef.current = addDraft;

  // "N" anywhere on the page = add.
  useEffect(() => {
    const on = () => setTrade({ ...addRef.current });
    window.addEventListener("ledger:add", on);
    return () => window.removeEventListener("ledger:add", on);
  }, []);

  // Open from a ?add=1 link once per visit (a refresh after saving must not reopen it).
  const openedFromUrl = useRef(false);
  useEffect(() => {
    if (sp.get("add") === "1" && !openedFromUrl.current) {
      openedFromUrl.current = true;
      setTrade({ ...addRef.current });
    }
  }, [sp]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? rows.filter((r) => `${r.symbol} ${r.name}`.toLowerCase().includes(s)) : rows;
    const val = (r: HoldingRow): number | string => {
      switch (sort.key) {
        case "name":
          return (r.assetClass === "mf" ? r.name : r.symbol).toLowerCase();
        case "value":
          return r.valueInr;
        case "pnl":
          return r.pnlPct ?? -Infinity;
        case "day":
          return r.dayChangePct ?? -Infinity;
        case "xirr":
          return r.xirr ?? -Infinity;
        case "weight":
          return r.weightPct;
      }
    };
    return [...list].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [rows, q, sort]);

  const totals = useMemo(() => {
    const inr = (r: HoldingRow, v: number) => (r.currency === "USD" ? v * (r.valueInr / (r.value || 1)) : v);
    const allUsd = rows.length > 0 && rows.every((r) => r.currency === "USD");
    const sum = (f: (r: HoldingRow) => number) => filtered.reduce((s, r) => s + f(r), 0);
    return allUsd
      ? { ccy: "USD" as const, value: sum((r) => r.value), invested: sum((r) => r.invested), day: sum((r) => r.dayChange) }
      : { ccy: "INR" as const, value: sum((r) => r.valueInr), invested: sum((r) => inr(r, r.invested)), day: sum((r) => r.dayChangeInr) };
  }, [filtered, rows]);

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "name" ? 1 : -1 }));

  const SortHead = ({ k, children, className = "" }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th scope="col" className={cx("whitespace-nowrap pb-3 font-medium", className)} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button onClick={() => toggleSort(k)} className={cx("inline-flex items-center gap-1 rounded transition-colors hover:text-ink", sort.key === k && "text-ink")}>
        {children}
        {sort.key === k ? sort.dir === 1 ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden /> : <span className="w-3" />}
      </button>
    </th>
  );

  const remove = (r: HoldingRow) =>
    start(async () => {
      const res = await deleteHoldingAction(r.instrumentId, r.owner);
      setConfirmDel(null);
      if (res.ok) {
        toast(`${r.symbol} removed.`);
        router.refresh();
      } else toast(res.error, { tone: "error" });
    });

  const T = (r: HoldingRow, v: number, opts: { short?: boolean; sign?: boolean; className?: string; unit?: boolean } = {}) => <M row={r} v={v} showIn={showIn} {...opts} />;
  const displayName = (r: HoldingRow) => (r.assetClass === "mf" ? r.name : r.symbol);
  const subName = (r: HoldingRow) => (r.assetClass === "mf" ? `Fund · ${r.symbol}` : r.name);

  // The sheet and dialog sit in the same tree position in both layouts below. Otherwise the
  // first save (empty -> table) would throw away the open sheet and mount a fresh one.
  const dialogs = (
    <>
      <TradeSheet open={!!trade} onOpenChange={(o) => { if (!o) { setTrade(null); addParamCleaner(router)(); } }} draft={trade} />
      <ConfirmDialog
        open={!!confirmDel}
        onOpenChange={(o) => !o && setConfirmDel(null)}
        title={`Remove ${confirmDel ? displayName(confirmDel) : ""}?`}
        body={confirmDel ? `This deletes every ${confirmDel.symbol} transaction${confirmDel.owner === "family" ? ` for both ${names.me} and ${names.partner}` : ` for ${names[confirmDel.owner]}`}. It can't be undone.` : ""}
        confirmLabel="Remove"
        pending={pending}
        onConfirm={() => confirmDel && remove(confirmDel)}
      />
      <SetCostSheet row={costRow} onClose={() => setCostRow(null)} />
    </>
  );

  if (rows.length === 0) {
    return (
      <>
        <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-rule-strong px-6 py-10 md:items-center md:text-center">
          <p className="text-[15px] font-medium">{emptyTitle}</p>
          {emptyBody && <p className="max-w-md text-[14px] text-muted">{emptyBody}</p>}
          <div className="flex gap-2">
            <button className={btn.primary} onClick={() => setTrade({ ...addDraft })}>
              <Plus size={15} aria-hidden /> Add
            </button>
            <a href="/import" className={btn.secondary}>Import CSV</a>
          </div>
        </div>
        {dialogs}
      </>
    );
  }

  const rowMenu = (r: HoldingRow) => (
    <div className="relative">
      <button className={cx(btn.icon, "size-8")} aria-label={`Actions for ${displayName(r)}`} aria-haspopup="menu" aria-expanded={menu === r.key} onClick={(e) => { e.stopPropagation(); setMenu(menu === r.key ? null : r.key); }}>
        <MoreHorizontal size={16} />
      </button>
      {menu === r.key && (
        <>
          <div className="fixed inset-0 z-10" onClick={(e) => { e.stopPropagation(); setMenu(null); }} />
          <div role="menu" className="fade-up absolute right-0 top-9 z-20 w-48 rounded-[10px] border border-rule bg-surface p-1 text-left shadow-[var(--shadow-pop)]">
            {(["buy", "sell", "dividend"] as const).map((t) => (
              <button
                key={t}
                role="menuitem"
                className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu(null);
                  setTrade({ owner: r.owners.length === 1 ? r.owners[0] : undefined, exchange: r.exchange as TradeDraft["exchange"], symbol: r.symbol, name: r.name, type: t, kind: r.kind === "etf" ? "etf" : "stock" });
                }}
              >
                {t === "buy" ? <Plus size={14} aria-hidden /> : t === "sell" ? <ArrowLeftRight size={14} aria-hidden /> : <span className="w-3.5 text-center text-[12px]">₹</span>}
                {t === "buy" ? "Buy more" : t === "sell" ? "Record a sale" : "Record a dividend"}
              </button>
            ))}
            {r.costUnknown && (
              <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink" onClick={(e) => { e.stopPropagation(); setMenu(null); setCostFor(r); }}>
                <Tag size={14} aria-hidden /> Set purchase cost…
              </button>
            )}
            <div className="my-1 h-px bg-rule" />
            <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-loss hover:bg-loss-soft" onClick={(e) => { e.stopPropagation(); setMenu(null); setConfirmDel(r); }}>
              <Trash2 size={14} aria-hidden /> Remove holding
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <>
    <div>
      <div className="mb-4 flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-[280px]">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter holdings…"
            aria-label="Filter holdings"
            className="h-9 w-full rounded-[9px] border border-rule bg-surface pl-9 pr-8 text-[14px] outline-none transition-[border-color,box-shadow] placeholder:text-faint hover:border-rule-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]"
          />
          {q && (
            <button onClick={() => setQ("")} className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-faint hover:text-ink" aria-label="Clear filter">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="hidden flex-1 sm:block" />
        <button className={btn.primary} onClick={() => setTrade({ ...addDraft })}>
          <Plus size={15} aria-hidden /> Add <span className="hidden text-accent-ink/70 sm:inline">N</span>
        </button>
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-[12px] border border-rule bg-surface md:block">
        <table className="w-full text-[14px] [&_td]:whitespace-nowrap">
          <thead>
            <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:pt-3.5 [&>th:first-child]:pl-5 [&>th:last-child]:pr-3">
              <SortHead k="name">Holding</SortHead>
              <th scope="col" className="hidden whitespace-nowrap pb-3 text-right font-medium xl:table-cell">Qty · Avg</th>
              <SortHead k="day" className="text-right">Price · Today</SortHead>
              <SortHead k="value" className="text-right">Value</SortHead>
              <SortHead k="pnl" className="text-right">Profit</SortHead>
              <SortHead k="xirr" className="hidden text-right lg:table-cell">XIRR</SortHead>
              <SortHead k="weight" className="text-right">Weight</SortHead>
              <th className="w-12" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const expanded = open.has(r.key);
              return (
                <Fragment key={r.key}>
                  <tr className={cx("group border-b border-rule transition-colors last:border-0 hover:bg-surface-2/60", r.split && "cursor-pointer")} onClick={() => r.split && setOpen((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })}>
                    <td className="py-3.5 pl-5 pr-3">
                      <div className="flex items-center gap-2">
                        {r.split ? (
                          <button
                            className="-ml-2 grid size-6 shrink-0 place-items-center rounded text-faint hover:text-ink"
                            aria-expanded={expanded}
                            aria-label={`${expanded ? "Hide" : "Show"} ${names.me} and ${names.partner} split for ${displayName(r)}`}
                            onClick={(e) => { e.stopPropagation(); setOpen((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; }); }}
                          >
                            <ChevronRight size={14} className={cx("transition-transform duration-200", expanded && "rotate-90")} aria-hidden />
                          </button>
                        ) : null}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={cx("font-medium", r.assetClass === "mf" && "block max-w-[180px] truncate lg:max-w-[260px]")}>{displayName(r)}</span>
                            {owner === "family" && r.owners.length === 1 && <OwnerTag owner={r.owners[0]} />}
                            {r.split && <span className="text-[11px] text-muted">{names.me} + {names.partner}</span>}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-muted">
                            <span className="block max-w-[160px] truncate lg:max-w-[220px]">{showClass ? (r.assetClass === "us" ? "US" : r.assetClass === "mf" ? "Mutual fund" : "India") + " · " : ""}{subName(r)}</span>
                            <TermBadge row={r} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden py-3.5 pr-3 text-right xl:table-cell">
                      <div className="num">{formatQty(r.qty)}</div>
                      <div className="mt-0.5 text-[12px] text-muted">{r.costUnknown ? "avg not set" : T(r, r.avgCost, { unit: true })}</div>
                    </td>
                    <td className="py-3.5 pr-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {r.missingPrice ? <span className="text-faint" title="No price yet">—</span> : T(r, r.price!, { unit: true })}
                        {r.stale && !r.missingPrice && <span className="size-1.5 rounded-full bg-warn" title="Price is more than 4 days old" />}
                      </div>
                      <div className="mt-0.5 text-[12px]"><PctDelta pct={r.dayChangePct} decimals={2} /></div>
                    </td>
                    <td className="py-3.5 pr-3 text-right">
                      <div className="font-medium">{T(r, r.value)}</div>
                      <div className="mt-0.5 text-[12px] text-muted">{r.costUnknown ? "cost not set" : <>{T(r, r.invested)} in</>}</div>
                    </td>
                    <td className="py-3.5 pr-3 text-right">
                      {r.costUnknown ? (
                        <CostNotSet row={r} onSet={() => setCostFor(r)} />
                      ) : (
                        <>
                          <div className={cx(r.pnl > 0 ? "text-gain" : r.pnl < 0 ? "text-loss" : "")}>{T(r, r.pnl, { sign: true })}</div>
                          <div className="mt-0.5 text-[12px]"><PctDelta pct={r.pnlPct} /></div>
                        </>
                      )}
                    </td>
                    <td className="hidden py-3.5 pr-3 text-right lg:table-cell"><XirrCell row={r} /></td>
                    <td className="py-3.5 pr-3 text-right">
                      <div className="num">{formatPct(r.weightPct)}</div>
                      <div className="ml-auto mt-1.5 h-1 w-14 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.min(100, r.weightPct)}%` }} />
                      </div>
                    </td>
                    <td className="py-3.5 pr-3 text-right" onClick={(e) => e.stopPropagation()}>{rowMenu(r)}</td>
                  </tr>
                  {expanded &&
                    r.split?.map((s) => (
                      <tr key={s.key} className="fade-up border-b border-rule bg-surface-2/40 text-[13px]">
                        <td className="py-2.5 pl-12 pr-3"><OwnerTag owner={s.owner} /></td>
                        <td className="hidden py-2.5 pr-3 text-right xl:table-cell"><span className="num">{formatQty(s.qty)}</span> <span className="text-muted">@ {T(s, s.avgCost, { unit: true })}</span></td>
                        <td className="py-2.5 pr-3 text-right"><Delta inr={s.currency === "INR" ? s.dayChange : undefined} usd={s.currency === "USD" ? s.dayChange : undefined} showPct={false} /></td>
                        <td className="py-2.5 pr-3 text-right">{T(s, s.value)}</td>
                        <td className="py-2.5 pr-3 text-right"><PctDelta pct={s.pnlPct} /></td>
                        <td className="hidden py-2.5 pr-3 text-right lg:table-cell"><XirrCell row={s} compact /></td>
                        <td className="num py-2.5 pr-3 text-right">{formatPct(s.weightPct)}</td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-rule-strong bg-surface-2/50 text-[14px] font-medium">
              <td className="py-3.5 pl-5">{q ? `${filtered.length} shown` : `Total · ${rows.length} holding${rows.length === 1 ? "" : "s"}`}</td>
              <td className="hidden xl:table-cell" />
              <td className="py-3.5 pr-3 text-right">
                {totals.ccy === "USD" ? <Delta usd={totals.day} as={showIn === "native" ? "USD" : showIn} showPct={false} /> : <Delta inr={totals.day} as={showIn === "native" ? "INR" : showIn} showPct={false} />}
              </td>
              <td className="py-3.5 pr-3 text-right">{totals.ccy === "USD" ? <Money usd={totals.value} as={showIn === "native" ? "USD" : showIn} /> : <Money inr={totals.value} as={showIn === "native" ? "INR" : showIn} />}</td>
              <td className="py-3.5 pr-3 text-right">
                <span className={totals.value - totals.invested >= 0 ? "text-gain" : "text-loss"}>
                  {totals.ccy === "USD" ? <Money usd={totals.value - totals.invested} as={showIn === "native" ? "USD" : showIn} sign /> : <Money inr={totals.value - totals.invested} as={showIn === "native" ? "INR" : showIn} sign />}
                </span>
                <div className="text-[12px] font-normal"><PctDelta pct={totals.invested > 0 ? ((totals.value - totals.invested) / totals.invested) * 100 : null} /></div>
              </td>
              <td className="hidden lg:table-cell" />
              <td />
              <td />
            </tr>
          </tfoot>
        </table>
        {filtered.length === 0 && <p className="px-5 py-8 text-center text-[14px] text-muted">Nothing matches “{q}”.</p>}
      </div>

      {/* Phone: stacked rows */}
      <ul className="divide-y divide-rule overflow-hidden rounded-[12px] border border-rule bg-surface md:hidden">
        {filtered.map((r) => {
          const expanded = open.has(r.key);
          return (
            <li key={r.key}>
              <button className="flex w-full items-center gap-3 px-4 py-3.5 text-left" aria-expanded={expanded} onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{displayName(r)}</span>
                    {owner === "family" && r.owners.length === 1 && <OwnerTag owner={r.owners[0]} />}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-muted">{formatQty(r.qty)} · {subName(r)}</div>
                </div>
                <div className="text-right">
                  <div className="font-medium">{T(r, r.value)}</div>
                  <div className="mt-0.5 text-[12px]">{r.costUnknown ? <span className="text-muted">cost not set</span> : <PctDelta pct={r.pnlPct} />}</div>
                </div>
                <ChevronDown size={16} className={cx("shrink-0 text-faint transition-transform duration-200", expanded && "rotate-180")} aria-hidden />
              </button>
              {expanded && (
                <div className="fade-up grid grid-cols-2 gap-x-4 gap-y-3 border-t border-rule bg-surface-2/40 px-4 py-4 text-[13px]">
                  <div><div className="text-muted">Avg cost</div><div className="mt-0.5">{r.costUnknown ? <button className="text-accent underline-offset-2 hover:underline" onClick={() => setCostFor(r)}>Set cost</button> : T(r, r.avgCost, { unit: true })}</div></div>
                  <div><div className="text-muted">Price</div><div className="mt-0.5">{r.missingPrice ? "—" : T(r, r.price!, { unit: true })} <PctDelta pct={r.dayChangePct} decimals={2} /></div></div>
                  <div><div className="text-muted">Invested</div><div className="mt-0.5">{T(r, r.invested)}</div></div>
                  <div><div className="text-muted">{r.costUnknown ? "Since import" : "Profit"}</div><div className={cx("mt-0.5", r.pnl >= 0 ? "text-gain" : "text-loss")}>{T(r, r.pnl, { sign: true })}</div></div>
                  <div><div className="text-muted">XIRR</div><div className="mt-0.5"><XirrCell row={r} /></div></div>
                  <div><div className="text-muted">Weight</div><div className="num mt-0.5">{formatPct(r.weightPct)}</div></div>
                  {r.split && (
                    <div className="col-span-2 space-y-1.5 border-t border-rule pt-3">
                      {r.split.map((s) => (
                        <div key={s.key} className="flex items-center justify-between"><span className="flex items-center gap-2"><OwnerTag owner={s.owner} /> <span className="num">{formatQty(s.qty)}</span></span>{T(s, s.value)}</div>
                      ))}
                    </div>
                  )}
                  <div className="col-span-2 flex gap-2 pt-1">
                    <button className={cx(btn.secondary, "flex-1")} onClick={() => setTrade({ owner: r.owners.length === 1 ? r.owners[0] : undefined, exchange: r.exchange as TradeDraft["exchange"], symbol: r.symbol, name: r.name, type: "buy" })}>Buy more</button>
                    <button className={cx(btn.secondary, "flex-1")} onClick={() => setTrade({ owner: r.owners.length === 1 ? r.owners[0] : undefined, exchange: r.exchange as TradeDraft["exchange"], symbol: r.symbol, name: r.name, type: "sell" })}>Sell</button>
                    <button className={btn.icon} aria-label={`Remove ${displayName(r)}`} onClick={() => setConfirmDel(r)}><Trash2 size={15} /></button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
        <li className="flex items-center justify-between bg-surface-2/50 px-4 py-3.5 text-[14px] font-medium">
          <span>Total</span>
          {totals.ccy === "USD" ? <Money usd={totals.value} as={showIn === "native" ? "USD" : showIn} /> : <Money inr={totals.value} as={showIn === "native" ? "INR" : showIn} />}
        </li>
      </ul>
    </div>
    {dialogs}
    </>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, body, confirmLabel, onConfirm, pending }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; body: string; confirmLabel: string; onConfirm: () => void; pending?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay fixed inset-0 z-50 bg-[rgb(17_17_16/0.32)]" />
        <Dialog.Content className="fade-up fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-[14px] border border-rule bg-surface p-6 shadow-[var(--shadow-pop)] outline-none">
          <Dialog.Title className="text-[17px] font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-[14px] leading-relaxed text-muted">{body}</Dialog.Description>
          <div className="mt-6 flex justify-end gap-2">
            <Dialog.Close className={btn.ghost}>Cancel</Dialog.Close>
            <button className={cx(btn.danger, "!bg-loss !text-white hover:!bg-loss/90 border-transparent")} onClick={onConfirm} disabled={pending}>
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CostNotSet({ row, onSet }: { row: HoldingRow; onSet: () => void }) {
  return (
    <span className="inline-flex flex-col items-end" title="Imported without a purchase cost (for example, inherited shares). Profit shown is the change since import. Set the real cost for true profit and returns.">
      <button onClick={(e) => { e.stopPropagation(); onSet(); }} className="text-[13px] font-medium text-accent underline-offset-2 hover:underline">
        Set cost
      </button>
      <span className="mt-0.5 text-[12px] text-muted">
        <PctDelta pct={row.pnlPct} /> since import
      </span>
    </span>
  );
}

function SetCostSheet({ row, onClose }: { row: HoldingRow | null; onClose: () => void }) {
  const router = useRouter();
  const [cost, setCost] = useState("");
  const [date, setDate] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ccy = row?.currency === "USD" ? "$" : "₹";
  const owner = row && row.owner !== "family" ? row.owner : row?.owners[0];
  const save = () =>
    row &&
    owner &&
    start(async () => {
      const r = await setCostAction(row.instrumentId, owner, Number(cost.replace(/[₹$,\s]/g, "")), date || null);
      if (r.ok) {
        toast(r.message ?? "Saved.");
        setCost("");
        setDate("");
        setErr(null);
        onClose();
        router.refresh();
      } else setErr(r.error);
    });
  return (
    <Sheet
      open={!!row}
      onOpenChange={(o) => !o && onClose()}
      title={`Purchase cost${row ? ` · ${row.assetClass === "mf" ? row.name : row.symbol}` : ""}`}
      description="For holdings imported without one, such as shares moved from another account."
      footer={
        <>
          <button className={btn.ghost} onClick={onClose}>Cancel</button>
          <button className={btn.primary} onClick={save} disabled={pending}>
            {pending && <Loader2 size={14} className="spin" aria-hidden />} Save cost
          </button>
        </>
      }
    >
      <form className="space-y-5" autoComplete="off" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={`Average cost per ${row?.assetClass === "mf" ? "unit" : "share"} (${ccy})`} htmlFor="sc-cost" hint="From a contract note, CAS or the registrar (CAMS / KFintech for funds).">
          <input id="sc-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={cx(inputCls, "num")} autoFocus />
        </Field>
        <Field label="Bought on" htmlFor="sc-date" optional hint="Adding the date gives a true yearly return and long/short-term status.">
          <input id="sc-date" type="date" max={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </Field>
        {err && <p role="alert" className="rounded-[9px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss">{err}</p>}
      </form>
    </Sheet>
  );
}
