"use client";
// Display preferences shared by every money figure: ₹/$ and hide-amounts.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { formatMoney, formatPct, type Ccy } from "@/lib/finance/format";
import { DEFAULT_NAMES, type Names } from "@/lib/people";
import { setPrefAction } from "@/app/actions";

interface DisplayCtx {
  ccy: Ccy;
  setCcy: (c: Ccy) => void;
  usdInr: number;
  hide: boolean;
  toggleHide: () => void;
  names: Names;
  demo: boolean;
}

const Ctx = createContext<DisplayCtx>({ ccy: "INR", setCcy: () => {}, usdInr: 85, hide: false, toggleHide: () => {}, names: DEFAULT_NAMES, demo: false });

export function DisplayProvider({ children, ccy: initialCcy, usdInr, hide: initialHide, names, demo }: { children: React.ReactNode; ccy: Ccy; usdInr: number; hide: boolean; names: Names; demo: boolean }) {
  const [ccy, setCcyState] = useState<Ccy>(initialCcy);
  const [hide, setHide] = useState(initialHide);

  const setCcy = useCallback((c: Ccy) => {
    setCcyState(c);
    void setPrefAction("ccy", c);
  }, []);

  const toggleHide = useCallback(() => {
    setHide((h) => {
      const next = !h;
      document.documentElement.classList.toggle("hide-amounts", next);
      void setPrefAction("hide", next ? "1" : "0");
      return next;
    });
  }, []);

  return <Ctx.Provider value={{ ccy, setCcy, usdInr, hide, toggleHide, names, demo }}>{children}</Ctx.Provider>;
}

export function useDisplay() {
  return useContext(Ctx);
}

/** The two people's names, as set in Settings. */
export function useNames(): Names {
  return useContext(Ctx).names;
}

interface MoneyProps {
  /** Amount in rupees. Shown in $ when the display currency is USD. */
  inr?: number;
  /** Amount in dollars (US holdings). Shown as-is unless `follow` and display is INR. */
  usd?: number;
  /** For `usd` amounts: convert to ₹ when the display currency is INR. Default: always $. */
  follow?: boolean;
  /** Force a currency regardless of the toggle. */
  as?: Ccy;
  short?: boolean;
  sign?: boolean;
  decimals?: number;
  className?: string;
  title?: string;
}

export function useMoney() {
  const { ccy, usdInr } = useDisplay();
  return useCallback(
    (p: Omit<MoneyProps, "className" | "title">): string => {
      let value: number;
      let cur: Ccy;
      if (p.usd !== undefined) {
        cur = p.as ?? (p.follow ? ccy : "USD");
        value = cur === "USD" ? p.usd : p.usd * usdInr;
      } else {
        cur = p.as ?? ccy;
        value = cur === "INR" ? p.inr ?? 0 : (p.inr ?? 0) / usdInr;
      }
      return formatMoney(value, cur, { short: p.short, sign: p.sign, decimals: p.decimals });
    },
    [ccy, usdInr],
  );
}

export function Money({ className = "", title, ...p }: MoneyProps) {
  const fmt = useMoney();
  return (
    <span className={`amt num ${className}`} title={title}>
      {fmt(p)}
    </span>
  );
}

/** Animated count-up for the hero number when it changes (≤ 400 ms). */
export function CountUpMoney({ inr, className = "" }: { inr: number; className?: string }) {
  const { ccy, usdInr } = useDisplay();
  const target = ccy === "INR" ? inr : inr / usdInr;
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || a === target) {
      setShown(target);
      from.current = target;
      return;
    }
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 400);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + (target - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return <span className={`amt num ${className}`}>{formatMoney(shown, ccy)}</span>;
}

/** A signed change: arrow + sign + colour, never colour alone. */
export function Delta({
  inr,
  usd,
  follow,
  pct,
  short,
  size = "sm",
  showPct = true,
  className = "",
  as,
}: {
  inr?: number;
  usd?: number;
  follow?: boolean;
  as?: Ccy;
  pct?: number | null;
  short?: boolean;
  size?: "sm" | "md";
  showPct?: boolean;
  className?: string;
}) {
  const fmt = useMoney();
  const v = usd ?? inr ?? 0;
  const tone = v > 0.004 ? "text-gain" : v < -0.004 ? "text-loss" : "text-muted";
  const Icon = v > 0.004 ? ArrowUpRight : v < -0.004 ? ArrowDownRight : null;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${tone} ${className}`}>
      {Icon && <Icon size={size === "md" ? 16 : 13} strokeWidth={2.25} aria-hidden />}
      <span className="amt num">{fmt({ inr, usd, follow, sign: true, short, as })}</span>
      {showPct && pct !== undefined && pct !== null && <span className="num opacity-80">({formatPct(pct, { sign: true })})</span>}
    </span>
  );
}

export function PctDelta({ pct, className = "", decimals = 1 }: { pct: number | null | undefined; className?: string; decimals?: number }) {
  if (pct === null || pct === undefined || !isFinite(pct)) return <span className={`num text-faint ${className}`}>—</span>;
  const tone = pct > 0.0499 ? "text-gain" : pct < -0.0499 ? "text-loss" : "text-muted";
  return <span className={`num ${tone} ${className}`}>{formatPct(pct, { sign: true, decimals })}</span>;
}
