"use client";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Loader2, Search } from "lucide-react";
import {
  lookupTickerAction,
  saveCashAction,
  saveFdAction,
  saveGoldAction,
  savePropertyAction,
  saveTradeAction,
  type ActionResult,
} from "@/app/actions";
import { daysBetween, formatDate, todayIST } from "@/lib/finance/dates";
import { fdMaturityAmount } from "@/lib/finance/fd";
import { formatINR, formatINRShort, formatPct } from "@/lib/finance/format";
import { addMonths } from "@/lib/finance/dates";
import type { Owner } from "@/lib/types";
import { useNames } from "./display";
import { Sheet } from "./sheet";
import { toast } from "./toast";
import { btn, cx } from "./ui";

// ---------- primitives ----------

/**
 * Submit a form to a server action WITHOUT React 19's automatic form reset, so whatever
 * the person typed survives a validation error.
 */
export function keepValues(action: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
}

export const inputCls =
  "h-11 w-full rounded-[9px] border border-rule-strong bg-surface px-3.5 text-[15px] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-faint hover:border-faint focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)] aria-[invalid=true]:border-loss";

export function Field({ label, hint, children, htmlFor, optional }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; optional?: boolean }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between text-[13px] font-medium text-ink-2">
        {label}
        {optional && <span className="text-[12px] font-normal text-faint">Optional</span>}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}

export function OwnerPicker({ value, onChange, name = "owner" }: { value: Owner | ""; onChange: (o: Owner) => void; name?: string }) {
  const names = useNames();
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium text-ink-2">Whose is this?</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["me", "partner"] as Owner[]).map((o) => (
          <label
            key={o}
            className={cx(
              "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[9px] border text-[15px] font-medium transition-[border-color,background-color,color] duration-150",
              value === o ? "border-accent bg-accent-soft text-accent" : "border-rule-strong text-ink-2 hover:border-faint",
            )}
          >
            <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} className="sr-only" required />
            <span className="truncate px-2">{names[o]}</span>
          </label>
        ))}
      </div>
      <input type="hidden" name={`${name}_check`} value={value} />
    </fieldset>
  );
}

function FormError({ state }: { state: ActionResult | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // Bring the error into view (it sits at the end of long sheets) and move focus to it.
    if (state && !state.ok) {
      ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      ref.current?.focus({ preventScroll: true });
    }
  }, [state]);
  if (!state || state.ok) return null;
  return (
    <p ref={ref} tabIndex={-1} role="alert" className="fade-up rounded-[9px] bg-loss-soft px-3.5 py-2.5 text-[14px] text-loss outline-none">
      {state.error}
    </p>
  );
}

/** Runs `fn` only when `open` goes from false to true (not when the draft changes while open). */
function useOnOpen(open: boolean, fn: () => void) {
  const was = useRef(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (open && !was.current) fnRef.current();
    was.current = open;
  }, [open]);
}

function useSaved(state: ActionResult | null, onDone: () => void) {
  const router = useRouter();
  const seen = useRef<ActionResult | null>(null);
  useEffect(() => {
    if (state && state !== seen.current) {
      seen.current = state;
      if (state.ok) {
        toast(state.message ?? "Saved.");
        onDone();
        router.refresh();
      }
    }
  }, [state, onDone, router]);
}

function SubmitBar({ pending, label, onCancel, form }: { pending: boolean; label: string; onCancel: () => void; form: string }) {
  return (
    <>
      <button type="button" className={btn.ghost} onClick={onCancel}>
        Cancel
      </button>
      <button type="submit" form={form} className={btn.primary} disabled={pending}>
        {pending && <Loader2 size={14} className="spin" aria-hidden />}
        {label}
      </button>
    </>
  );
}

// ---------- FD ----------

export interface FdDraft {
  id?: number;
  owner?: Owner;
  bank?: string;
  label?: string;
  principal?: number;
  ratePct?: number;
  startDate?: string;
  maturityDate?: string;
  notes?: string;
}

export function FdSheet({ open, onOpenChange, draft, banks }: { open: boolean; onOpenChange: (o: boolean) => void; draft: FdDraft | null; banks: string[] }) {
  const [state, action, pending] = useActionState(saveFdAction, null);
  const close = () => onOpenChange(false);
  useSaved(state, close);
  const formId = useId();
  const [owner, setOwner] = useState<Owner | "">(draft?.owner ?? "");
  const [principal, setPrincipal] = useState(draft?.principal ? String(draft.principal) : "");
  const [rate, setRate] = useState(draft?.ratePct !== undefined ? String(draft.ratePct) : "");
  const [start, setStart] = useState(draft?.startDate ?? todayIST());
  const [maturity, setMaturity] = useState(draft?.maturityDate ?? "");

  useOnOpen(open, () => {
      setOwner(draft?.owner ?? "");
      setPrincipal(draft?.principal ? String(draft.principal) : "");
      setRate(draft?.ratePct !== undefined ? String(draft.ratePct) : "");
      setStart(draft?.startDate ?? todayIST());
      setMaturity(draft?.maturityDate ?? "");
  });

  const preview = useMemo(() => {
    const p = Number(principal.replace(/,/g, ""));
    const r = Number(rate);
    if (!(p > 0) || !(r >= 0) || !start || !maturity || maturity <= start) return null;
    const amt = fdMaturityAmount({ principal: p, ratePct: r, startDate: start, maturityDate: maturity });
    return { amt, interest: amt - p, days: daysBetween(start, maturity) };
  }, [principal, rate, start, maturity]);

  const setTenure = (months: number) => {
    if (start) setMaturity(addMonths(start, months));
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={draft?.id ? "Edit FD" : "Add an FD"}
      description="Cumulative FD: interest compounds every quarter and is paid at maturity."
      footer={<SubmitBar pending={pending} label={draft?.id ? "Save changes" : "Add FD"} onCancel={close} form={formId} />}
    >
      <form id={formId} onSubmit={keepValues(action)} className="space-y-5" autoComplete="off" noValidate>
        {draft?.id && <input type="hidden" name="id" value={draft.id} />}
        <OwnerPicker value={owner} onChange={setOwner} />
        <Field label="Bank" htmlFor="fd-bank">
          <input id="fd-bank" name="bank" list="bank-list" defaultValue={draft?.bank} placeholder="State Bank of India" className={inputCls} autoComplete="off" required />
          <datalist id="bank-list">
            {banks.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)" htmlFor="fd-principal">
            <input id="fd-principal" name="principal" inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="2,50,000" className={cx(inputCls, "num")} required aria-describedby="fd-principal-words" />
            <p id="fd-principal-words" className="num mt-1.5 h-4 text-[12px] text-muted" aria-live="polite">
              {Number(principal.replace(/,/g, "")) > 0 ? formatINRShort(Number(principal.replace(/,/g, ""))) : ""}
            </p>
          </Field>
          <Field label="Rate (% a year)" htmlFor="fd-rate">
            <input id="fd-rate" name="rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="7.10" className={cx(inputCls, "num")} required />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date" htmlFor="fd-start">
            <input id="fd-start" name="start" type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} required />
          </Field>
          <Field label="Maturity date" htmlFor="fd-maturity">
            <input id="fd-maturity" name="maturity" type="date" value={maturity} min={start} onChange={(e) => setMaturity(e.target.value)} className={inputCls} required />
          </Field>
        </div>
        <div className="-mt-2 flex flex-wrap gap-1.5" aria-label="Quick tenure">
          {[
            ["6 mo", 6],
            ["1 yr", 12],
            ["2 yr", 24],
            ["3 yr", 36],
            ["5 yr", 60],
          ].map(([l, m]) => (
            <button key={l} type="button" onClick={() => setTenure(m as number)} className="h-7 rounded-[7px] border border-rule px-2.5 text-[12px] text-muted transition-colors hover:border-rule-strong hover:text-ink">
              {l}
            </button>
          ))}
        </div>

        <div aria-live="polite" className={cx("rounded-[10px] border px-4 py-3.5 transition-colors", preview ? "border-accent/30 bg-accent-soft/60" : "border-dashed border-rule-strong")}>
          {preview ? (
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-[12px] text-muted">At maturity · {formatDate(maturity)}</div>
                <div className="num mt-0.5 text-[22px] font-medium tracking-[-0.01em]">{formatINR(preview.amt)}</div>
              </div>
              <div className="text-right text-[13px]">
                <div className="num text-gain">+{formatINR(preview.interest)}</div>
                <div className="text-muted">{preview.days} days</div>
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-muted">Fill in amount, rate and dates to see the maturity amount.</p>
          )}
        </div>

        <Field label="Label" htmlFor="fd-label" optional hint="Something to tell FDs apart, like “tax saver” or the last 4 digits. Never the full account number.">
          <input id="fd-label" name="label" defaultValue={draft?.label} placeholder="2-year FD" className={inputCls} />
        </Field>
        <Field label="Notes" htmlFor="fd-notes" optional>
          <textarea id="fd-notes" name="notes" defaultValue={draft?.notes} rows={2} className={cx(inputCls, "h-auto py-2.5")} />
        </Field>
        <FormError state={state} />
      </form>
    </Sheet>
  );
}

// ---------- Trade (stock / MF / US) ----------

export interface TradeDraft {
  owner?: Owner;
  exchange?: "NSE" | "BSE" | "US" | "AMFI";
  symbol?: string;
  name?: string;
  type?: "buy" | "sell" | "dividend";
  kind?: "stock" | "etf";
}

export function TradeSheet({ open, onOpenChange, draft }: { open: boolean; onOpenChange: (o: boolean) => void; draft: TradeDraft | null }) {
  const [state, action, pending] = useActionState(saveTradeAction, null);
  const close = () => onOpenChange(false);
  useSaved(state, close);
  const formId = useId();
  const [owner, setOwner] = useState<Owner | "">(draft?.owner ?? "");
  const [exchange, setExchange] = useState(draft?.exchange ?? "NSE");
  const [type, setType] = useState(draft?.type ?? "buy");
  const [symbol, setSymbol] = useState(draft?.symbol ?? "");
  const [name, setName] = useState(draft?.name ?? "");
  const [lookup, setLookup] = useState<{ state: "idle" | "busy" | "found" | "none"; price?: number | null }>({ state: "idle" });
  const [, startLookup] = useTransition();

  useOnOpen(open, () => {
      setOwner(draft?.owner ?? "");
      setExchange(draft?.exchange ?? "NSE");
      setType(draft?.type ?? "buy");
      setSymbol(draft?.symbol ?? "");
      setName(draft?.name ?? "");
      setLookup({ state: "idle" });
  });

  const ccy = exchange === "US" ? "$" : "₹";
  const doLookup = () => {
    if (!symbol.trim()) return;
    setLookup({ state: "busy" });
    startLookup(async () => {
      const r = await lookupTickerAction(symbol.trim(), exchange);
      if (r) {
        setName(r.name);
        setLookup({ state: "found", price: r.price });
      } else setLookup({ state: "none" });
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={type === "sell" ? "Record a sale" : type === "dividend" ? "Record a dividend" : "Add a holding"}
      description="Add each purchase with its date to get a true return (XIRR)."
      footer={<SubmitBar pending={pending} label={type === "sell" ? "Record sale" : type === "dividend" ? "Record dividend" : "Add"} onCancel={close} form={formId} />}
    >
      <form id={formId} onSubmit={keepValues(action)} className="space-y-5" autoComplete="off" noValidate>
        <OwnerPicker value={owner} onChange={setOwner} />
        <Field label="Market">
          <div className="grid grid-cols-4 gap-1.5 rounded-[10px] bg-surface-2 p-1" role="radiogroup">
            {(
              [
                ["NSE", "NSE"],
                ["BSE", "BSE"],
                ["AMFI", "Fund"],
                ["US", "US"],
              ] as const
            ).map(([v, l]) => (
              <label key={v} className={cx("flex h-9 cursor-pointer items-center justify-center rounded-[7px] text-[14px] font-medium transition-colors", exchange === v ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:text-ink")}>
                <input type="radio" name="exchange" value={v} checked={exchange === v} onChange={() => { setExchange(v); setLookup({ state: "idle" }); }} className="sr-only" />
                {l}
              </label>
            ))}
          </div>
        </Field>
        <Field
          label={exchange === "AMFI" ? "AMFI scheme code" : "Ticker"}
          htmlFor="tr-symbol"
          hint={exchange === "AMFI" ? "The 6-digit code from your CAS or amfiindia.com, e.g. 122639." : exchange === "US" ? "e.g. VOO, MSFT" : "e.g. RELIANCE, SBIN"}
        >
          <div className="flex gap-2">
            <input
              id="tr-symbol"
              name="symbol"
              value={symbol}
              onChange={(e) => { setSymbol(e.target.value.toUpperCase()); setLookup({ state: "idle" }); }}
              onBlur={() => lookup.state === "idle" && symbol && doLookup()}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className={cx(inputCls, "uppercase")}
              required
            />
            <button type="button" onClick={doLookup} className={cx(btn.secondary, "h-11 shrink-0")} aria-label="Look up name and price">
              {lookup.state === "busy" ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
            </button>
          </div>
          {lookup.state === "found" && <p className="mt-1.5 text-[12px] text-gain">Found{lookup.price ? ` · last price ${ccy}${lookup.price.toLocaleString("en-IN")}` : ""}</p>}
          {lookup.state === "none" && <p className="mt-1.5 text-[12px] text-warn">Couldn&apos;t find that ticker. Check it, or add it anyway and set the name yourself.</p>}
        </Field>
        <Field label="Name" htmlFor="tr-name" optional>
          <input id="tr-name" name="name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Filled in from the ticker" />
        </Field>
        {exchange === "US" && (
          <Field label="Type">
            <select name="kind" defaultValue={draft?.kind ?? "stock"} className={inputCls}>
              <option value="stock">Stock</option>
              <option value="etf">ETF</option>
            </select>
          </Field>
        )}
        <Field label="Transaction">
          <div className="grid grid-cols-3 gap-1.5 rounded-[10px] bg-surface-2 p-1" role="radiogroup">
            {(["buy", "sell", "dividend"] as const).map((t) => (
              <label key={t} className={cx("flex h-9 cursor-pointer items-center justify-center rounded-[7px] text-[14px] font-medium capitalize transition-colors", type === t ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:text-ink")}>
                <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
                {t}
              </label>
            ))}
          </div>
        </Field>
        {type !== "dividend" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={exchange === "AMFI" ? "Units" : "Quantity"} htmlFor="tr-qty">
              <input id="tr-qty" name="qty" inputMode="decimal" className={cx(inputCls, "num")} required />
            </Field>
            <Field label={`Price per ${exchange === "AMFI" ? "unit" : "share"} (${ccy})`} htmlFor="tr-price">
              <input id="tr-price" name="price" inputMode="decimal" className={cx(inputCls, "num")} required />
            </Field>
          </div>
        ) : (
          <Field label={`Amount received (${ccy})`} htmlFor="tr-price">
            <input id="tr-price" name="price" inputMode="decimal" className={cx(inputCls, "num")} required />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" htmlFor="tr-date" optional>
            <input id="tr-date" name="date" type="date" max={todayIST()} defaultValue={todayIST()} className={inputCls} />
          </Field>
          {type !== "dividend" && (
            <Field label={`Charges (${ccy})`} htmlFor="tr-fees" optional>
              <input id="tr-fees" name="fees" inputMode="decimal" placeholder="0" className={cx(inputCls, "num")} />
            </Field>
          )}
        </div>
        <FormError state={state} />
      </form>
    </Sheet>
  );
}

// ---------- Gold ----------

export interface GoldDraft {
  id?: number;
  owner?: Owner;
  description?: string;
  grams?: number;
  purchaseDate?: string | null;
  purchasePriceInr?: number | null;
}

export function GoldSheet({ open, onOpenChange, draft }: { open: boolean; onOpenChange: (o: boolean) => void; draft: GoldDraft | null }) {
  const [state, action, pending] = useActionState(saveGoldAction, null);
  const close = () => onOpenChange(false);
  useSaved(state, close);
  const formId = useId();
  const [owner, setOwner] = useState<Owner | "">(draft?.owner ?? "");
  useOnOpen(open, () => setOwner(draft?.owner ?? ""));
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={draft?.id ? "Edit gold" : "Add gold"} description="24K coins and bars, valued at today's Indian rate." footer={<SubmitBar pending={pending} label={draft?.id ? "Save" : "Add gold"} onCancel={close} form={formId} />}>
      <form id={formId} onSubmit={keepValues(action)} key={draft?.id ?? "new"} className="space-y-5" autoComplete="off" noValidate>
        {draft?.id && <input type="hidden" name="id" value={draft.id} />}
        <OwnerPicker value={owner} onChange={setOwner} />
        <Field label="Description" htmlFor="g-desc">
          <input id="g-desc" name="description" defaultValue={draft?.description} placeholder="24K coin, 10 g" className={inputCls} />
        </Field>
        <Field label="Weight (grams)" htmlFor="g-grams">
          <input id="g-grams" name="grams" inputMode="decimal" defaultValue={draft?.grams} className={cx(inputCls, "num")} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Bought on" htmlFor="g-date" optional>
            <input id="g-date" name="date" type="date" max={todayIST()} defaultValue={draft?.purchaseDate ?? ""} className={inputCls} />
          </Field>
          <Field label="Paid in total (₹)" htmlFor="g-cost" optional>
            <input id="g-cost" name="cost" inputMode="decimal" defaultValue={draft?.purchasePriceInr ?? ""} className={cx(inputCls, "num")} />
          </Field>
        </div>
        <p className="text-[12px] text-muted">Add the date and price paid to see profit and yearly return.</p>
        <FormError state={state} />
      </form>
    </Sheet>
  );
}

// ---------- Cash & property ----------

export function CashSheet({ open, onOpenChange, draft }: { open: boolean; onOpenChange: (o: boolean) => void; draft: { id?: number; owner?: Owner; label?: string; balance?: number; currency?: "INR" | "USD" } | null }) {
  const [state, action, pending] = useActionState(saveCashAction, null);
  const close = () => onOpenChange(false);
  useSaved(state, close);
  const formId = useId();
  const [owner, setOwner] = useState<Owner | "">(draft?.owner ?? "");
  useOnOpen(open, () => setOwner(draft?.owner ?? ""));
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={draft?.id ? "Update balance" : "Add cash"} footer={<SubmitBar pending={pending} label="Save" onCancel={close} form={formId} />}>
      <form id={formId} onSubmit={keepValues(action)} key={draft?.id ?? "new"} className="space-y-5" autoComplete="off" noValidate>
        {draft?.id && <input type="hidden" name="id" value={draft.id} />}
        <OwnerPicker value={owner} onChange={setOwner} />
        <Field label="Account" htmlFor="c-label">
          <input id="c-label" name="label" defaultValue={draft?.label} placeholder="SBI savings" className={inputCls} />
        </Field>
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <Field label="Balance" htmlFor="c-bal">
            <input id="c-bal" name="balance" inputMode="decimal" defaultValue={draft?.balance} className={cx(inputCls, "num")} />
          </Field>
          <Field label="Currency" htmlFor="c-ccy">
            <select id="c-ccy" name="currency" defaultValue={draft?.currency ?? "INR"} className={inputCls}>
              <option value="INR">₹ INR</option>
              <option value="USD">$ USD</option>
            </select>
          </Field>
        </div>
        <FormError state={state} />
      </form>
    </Sheet>
  );
}

export function PropertySheet({ open, onOpenChange, draft }: { open: boolean; onOpenChange: (o: boolean) => void; draft: { id?: number; owner?: Owner; label?: string; valueInr?: number } | null }) {
  const [state, action, pending] = useActionState(savePropertyAction, null);
  const close = () => onOpenChange(false);
  useSaved(state, close);
  const formId = useId();
  const [owner, setOwner] = useState<Owner | "">(draft?.owner ?? "");
  useOnOpen(open, () => setOwner(draft?.owner ?? ""));
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={draft?.id ? "Update property value" : "Add property"} description="Your own estimate. Not counted in net worth unless you switch it on." footer={<SubmitBar pending={pending} label="Save" onCancel={close} form={formId} />}>
      <form id={formId} onSubmit={keepValues(action)} key={draft?.id ?? "new"} className="space-y-5" autoComplete="off" noValidate>
        {draft?.id && <input type="hidden" name="id" value={draft.id} />}
        <OwnerPicker value={owner} onChange={setOwner} />
        <Field label="Name" htmlFor="p-label">
          <input id="p-label" name="label" defaultValue={draft?.label} placeholder="City flat" className={inputCls} />
        </Field>
        <Field label="Estimated value (₹)" htmlFor="p-val">
          <input id="p-val" name="value" inputMode="decimal" defaultValue={draft?.valueInr} className={cx(inputCls, "num")} />
        </Field>
        <FormError state={state} />
      </form>
    </Sheet>
  );
}

export { formatPct };
