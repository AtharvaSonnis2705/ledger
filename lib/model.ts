// Builds everything the pages show from the database: one pass, both owners,
// then filtered to one person or the family. Pure maths lives in lib/finance.
import "server-only";
import { getDb } from "./db";
import { cleanName, DEFAULT_NAMES, type Names } from "./people";
import { daysBetween, fyRange, fyStartYear, todayIST } from "./finance/dates";
import { fdInterestBetween, fdInterestInFY, fdStats, fyYearsSpanned, type FDInput } from "./finance/fd";
import { deriveHolding, termStatus, type Txn } from "./finance/holdings";
import { indiaGoldPer10g, usdPerGram } from "./finance/market";
import { benchmarkValue, xirr, type CashFlow } from "./finance/xirr";
import {
  ASSET_CLASSES,
  type AssetClass,
  type CashRow,
  type ClassSummary,
  type FDRow,
  type FYRow,
  type GoldRow,
  type HoldingRow,
  type MarketData,
  type Model,
  type Owner,
  type OwnerFilter,
  type PlanRow,
  type PropertyRow,
  type Quote,
} from "./types";

export const FALLBACK_USDINR = 85;
const STALE_DAYS = 4;

type Row = Record<string, unknown>;

function quote(key: string): Quote | null {
  const r = getDb()
    .prepare("SELECT value, prev, date, source, fetched_at FROM market WHERE key=? ORDER BY date DESC LIMIT 1")
    .get(key) as Row | undefined;
  if (!r) return null;
  return { value: r.value as number, prev: (r.prev as number) ?? null, date: r.date as string, source: r.source as string, fetchedAt: r.fetched_at as string };
}

export function getSetting(key: string, fallback = ""): string {
  const r = getDb().prepare("SELECT value FROM settings WHERE key=?").get(key) as { value: string } | undefined;
  return r?.value ?? fallback;
}

export function loadMarket(today: string): MarketData {
  const db = getDb();
  const usdInr = quote("USDINR");
  const goldUsdOz = quote("GOLD_USD_OZ");
  const premiumPct = Number(getSetting("gold_premium_pct", "6")) || 0;
  const override = Number(getSetting("gold_override_inr_10g", "")) || 0;
  const rate = usdInr?.value ?? FALLBACK_USDINR;

  let inrPer10g: number | null = null;
  let prevInrPer10g: number | null = null;
  if (override > 0) {
    inrPer10g = override;
    prevInrPer10g = override;
  } else if (goldUsdOz) {
    inrPer10g = indiaGoldPer10g(goldUsdOz.value, rate, premiumPct);
    if (goldUsdOz.prev) prevInrPer10g = indiaGoldPer10g(goldUsdOz.prev, usdInr?.prev ?? rate, premiumPct);
  }

  const last = db.prepare("SELECT max(fetched_at) AS t FROM prices").get() as { t: string | null };
  const lastM = db.prepare("SELECT max(fetched_at) AS t FROM market").get() as { t: string | null };
  const pricesAsOf = [last.t, lastM.t].filter(Boolean).sort().pop() ?? null;
  const stale = !pricesAsOf || daysBetween(pricesAsOf.slice(0, 10), today) > STALE_DAYS;

  return {
    usdInr,
    usdInrUsed: rate,
    usdInrFallback: !usdInr,
    goldUsdOz,
    nifty: quote("NIFTY"),
    spx: quote("SPX"),
    gold: {
      inrPer10g,
      prevInrPer10g,
      usdPerGram: goldUsdOz ? usdPerGram(goldUsdOz.value) : null,
      premiumPct,
      isOverride: override > 0,
    },
    pricesAsOf,
    stale,
  };
}

export function loadNames(): Names {
  return { me: cleanName(getSetting("name_me"), DEFAULT_NAMES.me), partner: cleanName(getSetting("name_partner"), DEFAULT_NAMES.partner) };
}

export function loadPlan(): PlanRow[] {
  const rows = getDb().prepare("SELECT * FROM asset_class_plan").all() as Row[];
  const byKey = new Map(rows.map((r) => [r.asset_class as AssetClass, r]));
  return ASSET_CLASSES.map((c) => {
    const r = byKey.get(c);
    return {
      assetClass: c,
      benchmarkRatePct: (r?.benchmark_rate_pct as number) ?? 0,
      targetPct: (r?.target_pct as number) ?? 0,
      monthly: (r?.monthly_contribution as number) ?? 0,
    };
  });
}

function ownerMatch(owner: OwnerFilter, o: Owner) {
  return owner === "family" || owner === o;
}

interface OwnerHolding {
  instrumentId: number;
  owner: Owner;
  symbol: string;
  name: string;
  exchange: string;
  kind: "stock" | "etf" | "mf";
  assetClass: "in_stock" | "mf" | "us";
  currency: "INR" | "USD";
  derived: ReturnType<typeof deriveHolding>;
  price: number | null;
  prevClose: number | null;
  priceDate: string | null;
}

function loadOwnerHoldings(): OwnerHolding[] {
  const db = getDb();
  const instruments = db.prepare("SELECT * FROM instruments").all() as Row[];
  const txns = db.prepare("SELECT * FROM transactions ORDER BY date").all() as Row[];
  const latest = db
    .prepare(
      `SELECT p.instrument_id, p.close, p.prev_close, p.date FROM prices p
       JOIN (SELECT instrument_id, max(date) d FROM prices GROUP BY instrument_id) m
       ON m.instrument_id = p.instrument_id AND m.d = p.date`,
    )
    .all() as Row[];
  const priceBy = new Map(latest.map((p) => [p.instrument_id as number, p]));
  const instrBy = new Map(instruments.map((i) => [i.id as number, i]));

  const groups = new Map<string, Txn[]>();
  for (const t of txns) {
    const k = `${t.instrument_id}|${t.owner}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push({
      date: (t.date as string) ?? null,
      type: t.type as Txn["type"],
      qty: t.qty as number,
      price: t.price as number,
      fees: t.fees as number,
      costKnown: (t.cost_known as number) !== 0,
    });
  }

  const out: OwnerHolding[] = [];
  for (const [k, list] of groups) {
    const [iid, owner] = k.split("|");
    const inst = instrBy.get(Number(iid));
    if (!inst) continue;
    const derived = deriveHolding(list);
    if (derived.qty <= 0) continue;
    const p = priceBy.get(Number(iid));
    out.push({
      instrumentId: Number(iid),
      owner: owner as Owner,
      symbol: inst.symbol as string,
      name: inst.name as string,
      exchange: inst.exchange as string,
      kind: inst.kind as OwnerHolding["kind"],
      assetClass: inst.asset_class as OwnerHolding["assetClass"],
      currency: inst.currency as "INR" | "USD",
      derived,
      price: (p?.close as number) ?? null,
      prevClose: (p?.prev_close as number) ?? null,
      priceDate: (p?.date as string) ?? null,
    });
  }
  return out;
}

function buildHoldingRow(
  parts: OwnerHolding[],
  owner: OwnerFilter,
  today: string,
  usdInr: number,
  benchmarkRatePct: number,
): HoldingRow {
  const f = parts[0];
  const qty = parts.reduce((s, p) => s + p.derived.qty, 0);
  const invested = parts.reduce((s, p) => s + p.derived.invested, 0);
  const missingPrice = f.price === null;
  const price = f.price;
  const value = missingPrice ? invested : qty * price!;
  const dayChange = !missingPrice && f.prevClose ? qty * (price! - f.prevClose) : 0;
  const fx = f.currency === "USD" ? usdInr : 1;
  const flows: CashFlow[] = parts.flatMap((p) => p.derived.flows);
  const missingDate = flows.some((x) => x.date === null);
  const x = missingPrice ? null : xirr([...flows, { date: today, amount: value }]);
  const bv = benchmarkValue(flows, benchmarkRatePct, today);
  const lots = parts.flatMap((p) => p.derived.lots);
  const firstDate = flows.filter((f) => f.date).map((f) => f.date!).sort()[0];
  return {
    key: `${f.instrumentId}:${owner}`,
    instrumentId: f.instrumentId,
    owner,
    owners: parts.map((p) => p.owner),
    symbol: f.symbol,
    name: f.name,
    exchange: f.exchange,
    kind: f.kind,
    assetClass: f.assetClass,
    currency: f.currency,
    qty,
    avgCost: qty > 0 ? invested / qty : 0,
    invested,
    price,
    priceDate: f.priceDate,
    value,
    valueInr: value * fx,
    dayChange,
    dayChangeInr: dayChange * fx,
    dayChangePct: !missingPrice && f.prevClose ? ((price! - f.prevClose) / f.prevClose) * 100 : null,
    pnl: value - invested,
    pnlPct: invested > 0 ? ((value - invested) / invested) * 100 : null,
    xirr: x,
    benchmarkRatePct,
    benchmarkValue: bv,
    gap: bv === null || missingPrice ? null : value - bv,
    term: termStatus(lots, today, f.assetClass === "us" ? "US" : "IN"),
    weightPct: 0,
    weightNwPct: 0,
    missingPrice,
    missingDate,
    stale: !f.priceDate || daysBetween(f.priceDate, today) > STALE_DAYS,
    flows,
    heldDays: firstDate ? daysBetween(firstDate, today) : null,
    costUnknown: parts.some((p) => p.derived.costUnknown),
  };
}

export function buildModel(owner: OwnerFilter, now: Date = new Date()): Model {
  const db = getDb();
  const today = todayIST(now);
  const market = loadMarket(today);
  const usdInr = market.usdInrUsed;
  const plan = loadPlan();
  const planBy = Object.fromEntries(plan.map((p) => [p.assetClass, p])) as Record<AssetClass, PlanRow>;
  const includeProperty = getSetting("include_property", "0") === "1";

  // ---------- FDs ----------
  const fdRaw = db.prepare("SELECT * FROM fds ORDER BY maturity_date").all() as Row[];
  const allFds: FDRow[] = fdRaw.map((r) => {
    const input: FDInput = {
      principal: r.principal as number,
      ratePct: r.rate_pct as number,
      startDate: r.start_date as string,
      maturityDate: r.maturity_date as string,
    };
    const stats = fdStats(input, today);
    const status = r.status as FDRow["status"];
    return {
      id: r.id as number,
      owner: r.owner as Owner,
      bank: r.bank as string,
      label: r.label as string,
      principal: input.principal,
      ratePct: input.ratePct,
      startDate: input.startDate,
      maturityDate: input.maturityDate,
      status,
      notes: r.notes as string,
      stats,
      nwValue: status === "withdrawn" ? 0 : stats.isMatured ? stats.maturityAmount : input.principal,
      isDemo: (r.is_demo as number) === 1,
    };
  });
  const fds = allFds.filter((f) => ownerMatch(owner, f.owner));

  // FY interest table (all deposits ever held, incl. withdrawn: the interest was still earned).
  const fdInputs = (rows: FDRow[]) =>
    rows.map((f) => ({ owner: f.owner, input: { principal: f.principal, ratePct: f.ratePct, startDate: f.startDate, maturityDate: f.maturityDate } }));
  const allInputs = fdInputs(allFds);
  const currentFY = fyStartYear(today);
  const fyRows: FYRow[] = fyYearsSpanned(allInputs.map((x) => x.input)).map((fy) => {
    const sumFor = (o: Owner) => allInputs.filter((x) => x.owner === o).reduce((s, x) => s + fdInterestInFY(x.input, fy), 0);
    const me = sumFor("me");
    const partner = sumFor("partner");
    let toDate: FYRow["toDate"] = null;
    if (fy === currentFY) {
      const start = fyRange(fy).start;
      const td = (o: Owner) => allInputs.filter((x) => x.owner === o).reduce((s, x) => s + fdInterestBetween(x.input, start, today), 0);
      const tm = td("me");
      const to = td("partner");
      toDate = { me: tm, partner: to, family: tm + to };
    }
    return { fy, label: fyRange(fy).label, me, partner, family: me + partner, isCurrent: fy === currentFY, isFuture: fy > currentFY, toDate };
  });

  // ---------- Market holdings ----------
  const ownerHoldings = loadOwnerHoldings();
  const rowsFor = (cls: "in_stock" | "mf" | "us"): HoldingRow[] => {
    const relevant = ownerHoldings.filter((h) => h.assetClass === cls && ownerMatch(owner, h.owner));
    const bench = planBy[cls].benchmarkRatePct;
    if (owner !== "family") return relevant.map((h) => buildHoldingRow([h], owner, today, usdInr, bench));
    const byInst = new Map<number, OwnerHolding[]>();
    for (const h of relevant) {
      if (!byInst.has(h.instrumentId)) byInst.set(h.instrumentId, []);
      byInst.get(h.instrumentId)!.push(h);
    }
    return [...byInst.values()].map((parts) => {
      const row = buildHoldingRow(parts, "family", today, usdInr, bench);
      if (parts.length > 1) row.split = parts.map((p) => buildHoldingRow([p], p.owner, today, usdInr, bench));
      return row;
    });
  };
  const india = [...rowsFor("in_stock"), ...rowsFor("mf")];
  const us = rowsFor("us");

  // ---------- Gold ----------
  const goldRaw = db.prepare("SELECT * FROM gold_holdings ORDER BY id").all() as Row[];
  const perGramInr = market.gold.inrPer10g !== null ? market.gold.inrPer10g / 10 : null;
  const gold: GoldRow[] = goldRaw
    .filter((r) => ownerMatch(owner, r.owner as Owner))
    .map((r) => {
      const grams = r.grams as number;
      const cost = (r.purchase_price_inr as number) ?? null;
      const valueInr = perGramInr !== null ? grams * perGramInr : (cost ?? 0);
      const pd = (r.purchase_date as string) ?? null;
      return {
        id: r.id as number,
        owner: r.owner as Owner,
        description: r.description as string,
        grams,
        purchaseDate: pd,
        purchasePriceInr: cost,
        valueInr,
        valueUsd: valueInr / usdInr,
        pnl: cost !== null ? valueInr - cost : null,
        pnlPct: cost ? ((valueInr - cost) / cost) * 100 : null,
        xirr: cost && pd ? xirr([{ date: pd, amount: -cost }, { date: today, amount: valueInr }]) : null,
        weightNwPct: 0,
      };
    });

  // ---------- Cash & property ----------
  const cash: CashRow[] = (db.prepare("SELECT * FROM cash_accounts ORDER BY id").all() as Row[])
    .filter((r) => ownerMatch(owner, r.owner as Owner))
    .map((r) => ({
      id: r.id as number,
      owner: r.owner as Owner,
      label: r.label as string,
      balance: r.balance as number,
      currency: r.currency as "INR" | "USD",
      valueInr: (r.currency === "USD" ? usdInr : 1) * (r.balance as number),
      updatedAt: r.updated_at as string,
    }));
  const property: PropertyRow[] = (db.prepare("SELECT * FROM property ORDER BY id").all() as Row[])
    .filter((r) => ownerMatch(owner, r.owner as Owner))
    .map((r) => ({ id: r.id as number, owner: r.owner as Owner, label: r.label as string, valueInr: r.value_inr as number, asOf: r.as_of as string }));

  // ---------- Totals ----------
  const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
  const classValue: Record<AssetClass, number> = {
    fd: sum(fds.map((f) => f.nwValue)),
    in_stock: sum(india.filter((h) => h.assetClass === "in_stock").map((h) => h.valueInr)),
    mf: sum(india.filter((h) => h.assetClass === "mf").map((h) => h.valueInr)),
    us: sum(us.map((h) => h.valueInr)),
    gold: sum(gold.map((g) => g.valueInr)),
    cash: sum(cash.map((c) => c.valueInr)),
  };
  const liquidNetWorth = sum(Object.values(classValue));
  const propertyValue = sum(property.map((p) => p.valueInr));
  const netWorth = liquidNetWorth + (includeProperty ? propertyValue : 0);

  // Weights
  const sectionTotal = (rows: HoldingRow[]) => sum(rows.map((r) => r.valueInr));
  for (const set of [india, us]) {
    const tot = sectionTotal(set);
    for (const r of set) {
      r.weightPct = tot > 0 ? (r.valueInr / tot) * 100 : 0;
      r.weightNwPct = netWorth > 0 ? (r.valueInr / netWorth) * 100 : 0;
      for (const s of r.split ?? []) {
        s.weightPct = tot > 0 ? (s.valueInr / tot) * 100 : 0;
        s.weightNwPct = netWorth > 0 ? (s.valueInr / netWorth) * 100 : 0;
      }
    }
  }
  for (const gRow of gold) gRow.weightNwPct = netWorth > 0 ? (gRow.valueInr / netWorth) * 100 : 0;

  // Day change (market moves only; FD interest counts at maturity by design).
  const goldDay =
    market.gold.inrPer10g !== null && market.gold.prevInrPer10g !== null
      ? sum(gold.map((gRow) => (gRow.grams * (market.gold.inrPer10g! - market.gold.prevInrPer10g!)) / 10))
      : 0;
  const dayChangeInr = sum([...india, ...us].map((h) => h.dayChangeInr)) + goldDay;
  const base = netWorth - dayChangeInr;
  const dayChangePct = base > 0 && dayChangeInr !== 0 ? (dayChangeInr / base) * 100 : dayChangeInr === 0 ? 0 : null;

  // XIRR per class and overall (INR; US flows converted at today's rate, an approximation).
  const holdingFlows = (rows: HoldingRow[]) => {
    const ids = new Set(rows.map((r) => r.instrumentId));
    return ownerHoldings
      .filter((h) => ids.has(h.instrumentId) && ownerMatch(owner, h.owner) && h.price !== null && !h.derived.flows.some((f) => f.date === null))
      .flatMap((h) => h.derived.flows.map((f) => ({ date: f.date, amount: f.amount * (h.currency === "USD" ? usdInr : 1) })));
  };
  // Current value of only the holdings that have full dated history (pairs with holdingFlows).
  const datedValue = (rows: HoldingRow[]) => {
    const ids = new Set(rows.map((r) => r.instrumentId));
    return ownerHoldings
      .filter((h) => ids.has(h.instrumentId) && ownerMatch(owner, h.owner) && h.price !== null && !h.derived.flows.some((f) => f.date === null))
      .reduce((s, h) => s + h.derived.qty * h.price! * (h.currency === "USD" ? usdInr : 1), 0);
  };
  const fdFlows: CashFlow[] = fds
    .filter((f) => f.status === "active")
    .flatMap((f) => [{ date: f.startDate, amount: -f.principal }]);
  const fdTerminal = sum(fds.filter((f) => f.status === "active").map((f) => f.stats.valueToday));
  const goldFlows: CashFlow[] = gold.filter((gRow) => gRow.purchasePriceInr && gRow.purchaseDate).map((gRow) => ({ date: gRow.purchaseDate, amount: -gRow.purchasePriceInr! }));
  const goldTerminal = sum(gold.filter((gRow) => gRow.purchasePriceInr && gRow.purchaseDate).map((gRow) => gRow.valueInr));
  const classX = (flows: CashFlow[], terminal: number) => (flows.length && terminal > 0 ? xirr([...flows, { date: today, amount: terminal }]) : null);
  const inStockRows = india.filter((h) => h.assetClass === "in_stock");
  const mfRows = india.filter((h) => h.assetClass === "mf");
  const classXirr: Partial<Record<AssetClass, number | null>> = {
    fd: classX(fdFlows, fdTerminal),
    in_stock: classX(holdingFlows(inStockRows), datedValue(inStockRows)),
    mf: classX(holdingFlows(mfRows), datedValue(mfRows)),
    us: classX(holdingFlows(us), datedValue(us)),
    gold: classX(goldFlows, goldTerminal),
    cash: null,
  };
  const allFlows = [...fdFlows, ...holdingFlows([...india, ...us]), ...goldFlows];
  const allTerminal = fdTerminal + datedValue([...india, ...us]) + goldTerminal;
  const xirrAll = classX(allFlows, allTerminal);

  const investedClasses: AssetClass[] = ["fd", "in_stock", "mf", "us", "gold"];
  const investedTotal = sum(investedClasses.map((c) => classValue[c]));
  const blendedBenchmarkPct = investedTotal > 0 ? sum(investedClasses.map((c) => (classValue[c] / investedTotal) * planBy[c].benchmarkRatePct)) : null;
  const benchAll = blendedBenchmarkPct !== null ? benchmarkValue(allFlows, blendedBenchmarkPct, today) : null;
  const benchmarkGapInr = benchAll !== null && allFlows.length ? allTerminal - benchAll : null;

  const classes: ClassSummary[] = ASSET_CLASSES.map((c) => {
    const pct = liquidNetWorth > 0 ? (classValue[c] / liquidNetWorth) * 100 : 0;
    const t = planBy[c].targetPct;
    return {
      assetClass: c,
      valueInr: classValue[c],
      pct,
      targetPct: t,
      driftPct: pct - t,
      toMoveInr: (t / 100) * liquidNetWorth - classValue[c],
      benchmarkRatePct: planBy[c].benchmarkRatePct,
      xirr: classXirr[c] ?? null,
    };
  });

  // History (liquid net worth), from daily snapshots.
  const owners: Owner[] = owner === "family" ? ["me", "partner"] : [owner];
  const history = (
    db
      .prepare(`SELECT date, sum(value_inr) v FROM snapshots WHERE owner IN (${owners.map(() => "?").join(",")}) GROUP BY date ORDER BY date`)
      .all(...owners) as { date: string; v: number }[]
  ).map((r) => ({ date: r.date, value: r.v }));

  // Alerts: maturing within 7 days, or matured and not marked withdrawn.
  const alerts = fds
    .filter((f) => f.status === "active" && (f.stats.isMatured || f.stats.daysLeft <= 7))
    .map((f) => ({ fdId: f.id, bank: f.bank, owner: f.owner, daysLeft: f.stats.daysLeft, matured: f.stats.isMatured, amount: f.stats.maturityAmount }));

  const milestones = (db.prepare("SELECT * FROM milestones ORDER BY amount_inr").all() as Row[]).map((r) => ({
    id: r.id as number,
    label: r.label as string,
    amountInr: r.amount_inr as number,
  }));

  const demoCount = (db.prepare(
    "SELECT (SELECT count(*) FROM fds WHERE is_demo=1)+(SELECT count(*) FROM transactions WHERE is_demo=1)+(SELECT count(*) FROM gold_holdings WHERE is_demo=1) AS n",
  ).get() as { n: number }).n;
  const anyCount = (db.prepare(
    "SELECT (SELECT count(*) FROM fds)+(SELECT count(*) FROM transactions)+(SELECT count(*) FROM gold_holdings)+(SELECT count(*) FROM cash_accounts)+(SELECT count(*) FROM property) AS n",
  ).get() as { n: number }).n;

  return {
    names: loadNames(),
    owner,
    today,
    market,
    fds,
    india,
    us,
    gold,
    cash,
    property,
    classes,
    liquidNetWorth,
    propertyValue,
    includeProperty,
    netWorth,
    dayChangeInr,
    dayChangePct,
    xirrAll,
    blendedBenchmarkPct,
    benchmarkGapInr,
    fyRows,
    plan,
    milestones,
    history,
    alerts,
    hasDemo: demoCount > 0,
    isEmpty: anyCount === 0,
  };
}

/** Upsert today's per-owner, per-class values (powers the trend line). */
export function writeSnapshot(now: Date = new Date()) {
  const db = getDb();
  const today = todayIST(now);
  const stmt = db.prepare("INSERT OR REPLACE INTO snapshots (date, owner, asset_class, value_inr) VALUES (?,?,?,?)");
  db.transaction(() => {
    for (const o of ["me", "partner"] as Owner[]) {
      const m = buildModel(o, now);
      for (const c of m.classes) stmt.run(today, o, c.assetClass, c.valueInr);
    }
  })();
}
