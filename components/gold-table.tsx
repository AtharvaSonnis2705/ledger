"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteRowAction } from "@/app/actions";
import { formatDate } from "@/lib/finance/dates";
import { formatPct } from "@/lib/finance/format";
import type { GoldRow, OwnerFilter } from "@/lib/types";
import { Money, PctDelta } from "./display";
import { GoldSheet, type GoldDraft } from "./forms";
import { ConfirmDialog } from "./holdings-table";
import { toast } from "./toast";
import { addParamCleaner, btn, cx, OwnerTag } from "./ui";

export function GoldTable({ rows, owner }: { rows: GoldRow[]; owner: OwnerFilter }) {
  const sp = useSearchParams();
  const router = useRouter();
  const [draft, setDraft] = useState<GoldDraft | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [del, setDel] = useState<GoldRow | null>(null);
  const [pending, start] = useTransition();
  const blank = { owner: owner === "family" ? undefined : owner } as GoldDraft;

  const openedFromUrl = useRef(false);
  useEffect(() => {
    if (sp.get("add") === "1" && !openedFromUrl.current) {
      openedFromUrl.current = true;
      setDraft(blank);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);
  useEffect(() => {
    const on = () => setDraft({ owner: owner === "family" ? undefined : owner });
    window.addEventListener("ledger:add", on);
    return () => window.removeEventListener("ledger:add", on);
  }, [owner]);

  useEffect(() => {
    if (menu === null) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [menu]);

  const remove = (g: GoldRow) =>
    start(async () => {
      const r = await deleteRowAction("gold_holdings", g.id);
      setDel(null);
      if (r.ok) {
        toast("Gold entry deleted.");
        router.refresh();
      } else toast(r.error, { tone: "error" });
    });

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Holdings</h2>
        <button className={btn.primary} onClick={() => setDraft(blank)}>
          <Plus size={15} aria-hidden /> Add gold
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-rule-strong px-6 py-10 md:items-center md:text-center">
          <p className="text-[15px] font-medium">No gold recorded</p>
          <p className="max-w-md text-[14px] text-muted">Add coins and bars by weight. Ledger values them at today&apos;s 24K rate.</p>
        </div>
      ) : (
        <ul className="divide-y divide-rule overflow-hidden rounded-[12px] border border-rule bg-surface">
          {rows.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-surface-2/50">
              <div className="min-w-[180px] flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{g.description}</span>
                  {owner === "family" && <OwnerTag owner={g.owner} />}
                </div>
                <div className="mt-0.5 text-[12px] text-muted">
                  <span className="num">{g.grams} g</span> · {g.purchaseDate ? `bought ${formatDate(g.purchaseDate)}` : "purchase date not set"}
                </div>
              </div>
              <div className="w-[120px] text-right">
                <div className="font-medium"><Money inr={g.valueInr} /></div>
                <div className="mt-0.5 text-[12px] text-muted"><Money usd={g.valueUsd} as="USD" /></div>
              </div>
              <div className="w-[110px] text-right">
                {g.pnl === null ? (
                  <span className="text-[12px] text-faint">Add price paid</span>
                ) : (
                  <>
                    <div className={cx(g.pnl >= 0 ? "text-gain" : "text-loss")}><Money inr={g.pnl} sign /></div>
                    <div className="mt-0.5 text-[12px]"><PctDelta pct={g.pnlPct} /></div>
                  </>
                )}
              </div>
              <div className="w-[90px] text-right text-[13px] text-muted">
                XIRR <span className="num text-ink-2">{g.xirr === null ? "—" : formatPct(g.xirr * 100)}</span>
              </div>
              <div className="relative">
                <button className={cx(btn.icon, "size-8")} aria-label={`Actions for ${g.description}`} aria-haspopup="menu" aria-expanded={menu === g.id} onClick={() => setMenu(menu === g.id ? null : g.id)}>
                  <MoreHorizontal size={16} />
                </button>
                {menu === g.id && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
                    <div role="menu" className="fade-up absolute right-0 top-9 z-20 w-40 rounded-[10px] border border-rule bg-surface p-1 shadow-[var(--shadow-pop)]">
                      <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-ink-2 hover:bg-surface-2" onClick={() => { setMenu(null); setDraft({ id: g.id, owner: g.owner, description: g.description, grams: g.grams, purchaseDate: g.purchaseDate, purchasePriceInr: g.purchasePriceInr }); }}>
                        <Pencil size={14} aria-hidden /> Edit
                      </button>
                      <button role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-[14px] text-loss hover:bg-loss-soft" onClick={() => { setMenu(null); setDel(g); }}>
                        <Trash2 size={14} aria-hidden /> Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <GoldSheet open={!!draft} onOpenChange={(o) => { if (!o) { setDraft(null); addParamCleaner(router)(); } }} draft={draft} />
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete this gold entry?" body={del ? `${del.description}, ${del.grams} g. This can't be undone.` : ""} confirmLabel="Delete" pending={pending} onConfirm={() => del && remove(del)} />
    </div>
  );
}
