"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { AlertTriangle, Check, FileUp, Loader2, Download } from "lucide-react";
import { commitImportAction, previewImportAction } from "@/app/actions";
import { formatDate } from "@/lib/finance/dates";
import { formatQty } from "@/lib/finance/format";
import { detectKind, trimToHeader, type ImportKind, type ImportRow } from "@/lib/import/parse";
import { readXlsxRows, rowsToCsv } from "@/lib/import/xlsx";
import { findHeaderRow } from "@/lib/import/parse";
import type { Owner } from "@/lib/types";
import { OwnerPicker } from "./forms";
import { toast } from "./toast";
import { Badge, btn, Card, cx, OwnerTag } from "./ui";

type PreviewRow = ImportRow & { owner: Owner; currentQty: number | null; duplicate: boolean };

const KINDS: { k: ImportKind; title: string; body: string; how: string }[] = [
  { k: "zerodha_tradebook", title: "Zerodha tradebook", body: "Every buy and sell with dates. Best: gives true XIRR and long/short-term status.", how: "Console → Reports → Tradebook → Equity → download CSV (one year at a time)." },
  { k: "zerodha_holdings", title: "Zerodha holdings", body: "Current quantity and average price. Quick, but no dates, so no XIRR.", how: "Console → Portfolio → Holdings → Download → CSV." },
  { k: "indmoney", title: "INDmoney (US)", body: "US stocks and ETFs from the holdings report. Excel (.xlsx) or CSV both work.", how: "INDmoney → US Stocks → Reports → Holdings report. Download Excel or CSV and drop it here as it is." },
  { k: "demat", title: "Bank demat statement", body: "HDFC Bank (or any bank / CDSL) demat holding statement with ISIN codes. Shares and mutual funds; a missing purchase cost is fine.", how: "Download the demat holding statement from HDFC Bank NetBanking (or a CDSL/NSDL statement) as CSV or Excel. ISINs are matched to NSE tickers and AMFI fund codes." },
  { k: "generic", title: "Ledger template", body: "For anything else: other brokers, mutual fund folios, older purchases. One row per purchase.", how: "Download the template, fill it in Numbers or Excel, export CSV." },
];

export function ImportView() {
  const router = useRouter();
  const [kind, setKind] = useState<ImportKind>("zerodha_tradebook");
  const [owner, setOwner] = useState<Owner | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<{ rows: PreviewRow[]; skipped: { line: number; reason: string }[]; lookupErrors?: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [csv, setCsv] = useState<string | null>(null); // the file, from its header row down, as CSV
  const [detected, setDetected] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFile(null);
    setCsv(null);
    setDetected(null);
    setPreview(null);
    setError(null);
    if (input.current) input.current.value = "";
  };

  // Read the file here in the browser. Excel is converted to CSV, and every row above the
  // header (report titles, account numbers) is dropped before anything reaches Ledger's server.
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setPreview(null);
    setDetected(null);
    if (!/\.(csv|txt|xlsx)$/i.test(f.name)) return setError("Choose a .csv or .xlsx file. For an old .xls file, open it in Numbers or Excel and save as .xlsx or CSV.");
    if (f.size > 5_000_000) return setError("That file is over 5 MB.");
    try {
      let text: string;
      if (/\.xlsx$/i.test(f.name)) {
        const rows = readXlsxRows(new Uint8Array(await f.arrayBuffer()));
        text = rowsToCsv(rows.slice(findHeaderRow(rows)));
      } else {
        text = trimToHeader(await f.text());
      }
      const k = detectKind(text);
      setFile(f);
      setCsv(text);
      setError(null);
      if (k) {
        if (k !== kind) setDetected(KINDS.find((x) => x.k === k)!.title);
        setKind(k);
      }
    } catch {
      setFile(null);
      setCsv(null);
      setError("Couldn't read that file. If it's from Excel, save it again as .xlsx or CSV and try once more.");
    }
  };

  const runPreview = () => {
    if (!file || !csv) return;
    if (!owner && kind !== "generic") return setError("Choose whose holdings these are (step 2).");
    start(async () => {
      const r = await previewImportAction(kind, csv, (owner || "me") as Owner);
      if (!r.ok) return setError(r.error);
      if (r.rows.length === 0) {
        const guess = detectKind(csv);
        const hint = guess && guess !== kind ? ` This looks like a ${KINDS.find((x) => x.k === guess)!.title} file: choose that in step 1.` : "";
        return setError((r.skipped.length ? `No rows could be imported. Line ${r.skipped[0].line}: ${r.skipped[0].reason}.` : "No rows found in this file.") + hint);
      }
      setError(null);
      setPreview({ rows: r.rows as PreviewRow[], skipped: r.skipped, lookupErrors: r.lookupErrors });
    });
  };

  const commit = () =>
    preview &&
    start(async () => {
      const r = await commitImportAction(kind, preview.rows);
      if (r.ok) {
        toast(r.message ?? "Imported.");
        reset();
        router.refresh();
      } else setError(r.error);
    });

  const fresh = preview?.rows.filter((r) => !r.duplicate) ?? [];
  const soldCount = preview?.skipped.filter((x) => /fully sold|quantity is 0/.test(x.reason)).length ?? 0;
  const meta = KINDS.find((x) => x.k === kind)!;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-10">
      <div className="space-y-8">
        <fieldset>
          <legend className="mb-3 text-[13px] font-medium text-ink-2">1. What are you importing?</legend>
          <div className="grid gap-2">
            {KINDS.map((x) => (
              <label key={x.k} className={cx("flex cursor-pointer gap-3 rounded-[11px] border p-4 transition-colors duration-150", kind === x.k ? "border-accent bg-accent-soft/50" : "border-rule bg-surface hover:border-rule-strong")}>
                <input type="radio" name="kind" checked={kind === x.k} onChange={() => { setKind(x.k); setPreview(null); }} className="mt-1 size-4 accent-[var(--accent)]" />
                <span>
                  <span className="block font-medium">{x.title}</span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-muted">{x.body}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">Where to find it: {meta.how}</p>
          {kind === "generic" && (
            <a href="/api/template" className={cx(btn.secondary, "mt-3")}>
              <Download size={15} aria-hidden /> Download template
            </a>
          )}
        </fieldset>

        {kind !== "generic" ? (
          <div>
            <div className="mb-3 text-[13px] font-medium text-ink-2">2. Whose account is this?</div>
            <OwnerPicker value={owner} onChange={setOwner} name="import-owner" />
          </div>
        ) : (
          <p className="text-[13px] text-muted">2. The template has an <code className="rounded bg-surface-2 px-1">owner</code> column (me or partner) on each row.</p>
        )}
      </div>

      <div>
        <div className="mb-3 text-[13px] font-medium text-ink-2">3. Add the file</div>
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files[0]); }}
          className={cx("flex flex-col items-center justify-center gap-3 rounded-[14px] border-2 border-dashed px-6 py-10 text-center transition-colors duration-150", drag ? "border-accent bg-accent-soft/50" : "border-rule-strong bg-surface")}
        >
          <FileUp size={22} className={drag ? "text-accent" : "text-faint"} aria-hidden />
          {file ? (
            <div>
              <div className="font-medium">{file.name}</div>
              <div className="text-[12px] text-muted">{(file.size / 1024).toFixed(1)} KB · read in memory, never saved</div>
              {detected && <div className="mt-1 text-[12px] font-medium text-accent">Recognised as {detected}</div>}
            </div>
          ) : (
            <div>
              <div className="font-medium">Drop a CSV or Excel file here</div>
              <div className="text-[13px] text-muted">The file is read in memory and never stored.</div>
            </div>
          )}
          <div className="flex gap-2">
            <button className={btn.secondary} onClick={() => input.current?.click()}>{file ? "Choose another" : "Choose file"}</button>
            {file && !preview && (
              <button className={btn.primary} onClick={runPreview} disabled={pending}>
                {pending && <Loader2 size={14} className="spin" aria-hidden />} Preview
              </button>
            )}
          </div>
          <input ref={input} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} aria-label="Choose CSV file" />
        </div>

        {error && (
          <p role="alert" className="fade-up mt-4 flex items-start gap-2 rounded-[10px] bg-loss-soft px-4 py-3 text-[14px] text-loss">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {error}
          </p>
        )}

        {preview && (
          <div className="fade-up mt-6">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[15px] font-semibold">Preview</h3>
              <span className="text-[13px] text-muted">
                {fresh.length} to import{preview.rows.length - fresh.length > 0 ? ` · ${preview.rows.length - fresh.length} already imported` : ""}
                {soldCount > 0 ? ` · ${soldCount} fully sold, left out` : ""}
                {preview.skipped.length - soldCount > 0 ? ` · ${preview.skipped.length - soldCount} skipped` : ""}
              </span>
            </div>
            <Card className="max-h-[420px] overflow-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-rule text-left text-[12px] text-muted [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
                    <th>Symbol</th>
                    <th>Who</th>
                    <th>Type</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Price</th>
                    <th>Date</th>
                    <th>Effect</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r, i) => (
                    <tr key={i} className={cx("border-b border-rule last:border-0 [&>td]:px-3 [&>td]:py-2", r.duplicate && "text-faint")}>
                      <td>
                        <div className="font-medium">{r.exchange === "AMFI" && r.resolved ? <span className="line-clamp-1 max-w-[220px]" title={r.name}>{r.name}</span> : r.symbol}</div>
                        {r.isin && (
                          <div className="text-[11px] text-muted">
                            {r.resolved === false ? <span className="text-warn">No ticker found for {r.isin}</span> : r.exchange === "AMFI" ? `Fund ${r.symbol}` : r.name}
                          </div>
                        )}
                      </td>
                      <td><OwnerTag owner={r.owner} /></td>
                      <td className="capitalize">{r.type}</td>
                      <td className="num text-right">{formatQty(r.qty)}</td>
                      <td className="num whitespace-nowrap text-right">
                        {r.costKnown === false ? (
                          <span className="text-muted" title="No purchase cost in the file. You can set it later from the holding's menu.">No cost</span>
                        ) : (
                          <>{r.exchange === "US" ? "$" : "₹"}{r.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</>
                        )}
                      </td>
                      <td className="whitespace-nowrap">{r.date ? formatDate(r.date) : <span className="text-faint">no date</span>}</td>
                      <td className="whitespace-nowrap">
                        {r.duplicate ? (
                          <span>Already imported</span>
                        ) : r.mode === "holding" ? (
                          r.currentQty ? <Badge tone="warn">Replaces {formatQty(r.currentQty)}</Badge> : <Badge tone="accent">New</Badge>
                        ) : (
                          <Badge tone="neutral">Adds trade</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            {preview.rows.some((r) => r.costKnown === false) && (
              <p className="mt-3 rounded-[9px] bg-surface-2 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">
                {preview.rows.filter((r) => r.costKnown === false).length} holdings have no purchase cost in this file (common for inherited shares). They&apos;ll be valued at today&apos;s price, marked &ldquo;Cost not set&rdquo;, and you can add the real cost later from each holding&apos;s menu.
              </p>
            )}
            {preview.lookupErrors && preview.lookupErrors.length > 0 && (
              <p role="alert" className="mt-3 rounded-[9px] bg-warn-soft px-3.5 py-2.5 text-[13px] text-warn">
                Couldn&apos;t download the ticker lists ({preview.lookupErrors.join("; ")}). Holdings will import with their ISIN and the file&apos;s price. Try again later to get live prices.
              </p>
            )}
            {preview.skipped.length > 0 && (
              <details className="mt-3 text-[13px] text-muted">
                <summary className="cursor-pointer hover:text-ink">{preview.skipped.length} row{preview.skipped.length === 1 ? "" : "s"} left out</summary>
                <ul className="mt-2 space-y-1 pl-4">
                  {preview.skipped.slice(0, 30).map((s) => (
                    <li key={s.line}>Line {s.line}: {s.reason}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="mt-5 flex items-center gap-2">
              <button className={btn.primary} onClick={commit} disabled={pending || fresh.length === 0}>
                {pending ? <Loader2 size={14} className="spin" aria-hidden /> : <Check size={15} aria-hidden />} Import {fresh.length} row{fresh.length === 1 ? "" : "s"}
              </button>
              <button className={btn.ghost} onClick={reset}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
