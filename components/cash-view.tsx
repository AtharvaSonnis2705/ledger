"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteRowAction } from "@/app/actions";
import { formatDate } from "@/lib/finance/dates";
import type { CashRow, OwnerFilter, PropertyRow } from "@/lib/types";
import { IncludePropertyToggle } from "./action-buttons";
import { Money } from "./display";
import { CashSheet, PropertySheet } from "./forms";
import { ConfirmDialog } from "./holdings-table";
import { toast } from "./toast";
import { btn, cx, OwnerTag } from "./ui";

type CashDraft = Parameters<typeof CashSheet>[0]["draft"];
type PropDraft = Parameters<typeof PropertySheet>[0]["draft"];

export function CashView({ cash, property, owner, includeProperty }: { cash: CashRow[]; property: PropertyRow[]; owner: OwnerFilter; includeProperty: boolean }) {
  const router = useRouter();
  const [cashDraft, setCashDraft] = useState<CashDraft>(null);
  const [propDraft, setPropDraft] = useState<PropDraft>(null);
  const [del, setDel] = useState<{ table: "cash_accounts" | "property"; id: number; label: string } | null>(null);
  const [pending, start] = useTransition();
  const blankOwner = owner === "family" ? undefined : owner;

  const remove = () =>
    del &&
    start(async () => {
      const r = await deleteRowAction(del.table, del.id);
      setDel(null);
      if (r.ok) {
        toast(`${del.label} deleted.`);
        router.refresh();
      } else toast(r.error, { tone: "error" });
    });

  const List = ({ title, desc, action, children, empty }: { title: string; desc: React.ReactNode; action: React.ReactNode; children: React.ReactNode; empty: boolean }) => (
    <section className="mt-12 first:mt-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          <p className="mt-1 text-[13px] text-muted">{desc}</p>
        </div>
        {action}
      </div>
      {empty ? <div className="rounded-[12px] border border-dashed border-rule-strong px-6 py-8 text-[14px] text-muted">Nothing here yet.</div> : <ul className="divide-y divide-rule overflow-hidden rounded-[12px] border border-rule bg-surface">{children}</ul>}
    </section>
  );

  const Row = ({ title, sub, owner: o, right, onEdit, onDelete }: { title: string; sub: string; owner: "me" | "partner"; right: React.ReactNode; onEdit: () => void; onDelete: () => void }) => (
    <li className="group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-2/50">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{title}</span>
          {owner === "family" && <OwnerTag owner={o} />}
        </div>
        <div className="mt-0.5 text-[12px] text-muted">{sub}</div>
      </div>
      <div className="text-right">{right}</div>
      <div className="flex gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
        <button className={cx(btn.icon, "size-8")} onClick={onEdit} aria-label={`Edit ${title}`}><Pencil size={14} /></button>
        <button className={cx(btn.icon, "size-8 hover:text-loss")} onClick={onDelete} aria-label={`Delete ${title}`}><Trash2 size={14} /></button>
      </div>
    </li>
  );

  return (
    <div>
      <List
        title="Cash"
        desc="Savings and broker cash balances. Update them now and then: they don't fetch automatically."
        empty={cash.length === 0}
        action={<button className={btn.primary} onClick={() => setCashDraft({ owner: blankOwner })}><Plus size={15} aria-hidden /> Add cash</button>}
      >
        {cash.map((c) => (
          <Row
            key={c.id}
            title={c.label}
            sub={`Updated ${formatDate(c.updatedAt)}`}
            owner={c.owner}
            right={
              <>
                <div className="font-medium">{c.currency === "USD" ? <Money usd={c.balance} as="USD" decimals={2} /> : <Money inr={c.balance} as="INR" />}</div>
                {c.currency === "USD" && <div className="text-[12px] text-muted"><Money inr={c.valueInr} as="INR" /></div>}
              </>
            }
            onEdit={() => setCashDraft({ id: c.id, owner: c.owner, label: c.label, balance: c.balance, currency: c.currency })}
            onDelete={() => setDel({ table: "cash_accounts", id: c.id, label: c.label })}
          />
        ))}
      </List>

      <List
        title="Property"
        desc={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            Your own estimate. {includeProperty ? "Counted" : "Not counted"} in net worth.
            <IncludePropertyToggle on={includeProperty} />
          </span>
        }
        empty={property.length === 0}
        action={<button className={btn.secondary} onClick={() => setPropDraft({ owner: blankOwner })}><Plus size={15} aria-hidden /> Add property</button>}
      >
        {property.map((p) => (
          <Row
            key={p.id}
            title={p.label}
            sub={`Estimate as of ${formatDate(p.asOf)}`}
            owner={p.owner}
            right={<div className="font-medium"><Money inr={p.valueInr} /></div>}
            onEdit={() => setPropDraft({ id: p.id, owner: p.owner, label: p.label, valueInr: p.valueInr })}
            onDelete={() => setDel({ table: "property", id: p.id, label: p.label })}
          />
        ))}
      </List>

      <CashSheet open={!!cashDraft} onOpenChange={(o) => !o && setCashDraft(null)} draft={cashDraft} />
      <PropertySheet open={!!propDraft} onOpenChange={(o) => !o && setPropDraft(null)} draft={propDraft} />
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title={`Delete ${del?.label ?? ""}?`} body="This can't be undone." confirmLabel="Delete" pending={pending} onConfirm={remove} />
    </div>
  );
}
