import type { FDStats } from "./finance/fd";
import type { TermStatus } from "./finance/holdings";
import type { CashFlow } from "./finance/xirr";

export type Owner = "me" | "partner";
export type OwnerFilter = Owner | "family";
export type AssetClass = "fd" | "in_stock" | "mf" | "us" | "gold" | "cash";
export type Ccy = "INR" | "USD";

export const OWNERS: Owner[] = ["me", "partner"];
export const ASSET_CLASSES: AssetClass[] = ["fd", "in_stock", "mf", "us", "gold", "cash"];


export const CLASS_LABEL: Record<AssetClass, string> = {
  fd: "Fixed deposits",
  in_stock: "Indian stocks",
  mf: "Mutual funds",
  us: "US stocks & ETFs",
  gold: "Gold",
  cash: "Cash",
};

export const CLASS_SHORT: Record<AssetClass, string> = {
  fd: "FD",
  in_stock: "India",
  mf: "MF",
  us: "US",
  gold: "Gold",
  cash: "Cash",
};

export interface Quote {
  value: number;
  prev: number | null;
  date: string;
  source: string;
  fetchedAt: string;
}

export interface MarketData {
  usdInr: Quote | null;
  usdInrUsed: number; // the rate actually used (falls back if never fetched)
  usdInrFallback: boolean;
  goldUsdOz: Quote | null;
  nifty: Quote | null;
  spx: Quote | null;
  gold: {
    inrPer10g: number | null;
    prevInrPer10g: number | null;
    usdPerGram: number | null;
    premiumPct: number;
    isOverride: boolean;
  };
  pricesAsOf: string | null; // latest fetch timestamp (UTC ISO)
  stale: boolean;
}

export interface HoldingRow {
  key: string;
  instrumentId: number;
  owner: OwnerFilter; // "family" for a combined row
  owners: Owner[];
  symbol: string;
  name: string;
  exchange: string;
  kind: "stock" | "etf" | "mf";
  assetClass: "in_stock" | "mf" | "us";
  currency: Ccy;
  qty: number;
  avgCost: number;
  invested: number;
  price: number | null;
  priceDate: string | null;
  value: number; // native currency
  valueInr: number;
  dayChange: number; // native
  dayChangeInr: number;
  dayChangePct: number | null;
  pnl: number;
  pnlPct: number | null;
  xirr: number | null; // fraction
  benchmarkRatePct: number;
  benchmarkValue: number | null;
  gap: number | null;
  term: TermStatus;
  weightPct: number; // of its section
  weightNwPct: number; // of net worth
  missingPrice: boolean;
  missingDate: boolean;
  stale: boolean;
  flows: CashFlow[]; // native currency, money in negative
  heldDays: number | null; // since the first dated purchase
  costUnknown: boolean; // imported without a purchase cost: profit is measured from the import price
  split?: HoldingRow[];
}

export interface FDRow {
  id: number;
  owner: Owner;
  bank: string;
  label: string;
  principal: number;
  ratePct: number;
  startDate: string;
  maturityDate: string;
  status: "active" | "withdrawn";
  notes: string;
  stats: FDStats;
  nwValue: number;
  isDemo: boolean;
}

export interface GoldRow {
  id: number;
  owner: Owner;
  description: string;
  grams: number;
  purchaseDate: string | null;
  purchasePriceInr: number | null;
  valueInr: number;
  valueUsd: number;
  pnl: number | null;
  pnlPct: number | null;
  xirr: number | null;
  weightNwPct: number;
}

export interface CashRow {
  id: number;
  owner: Owner;
  label: string;
  balance: number;
  currency: Ccy;
  valueInr: number;
  updatedAt: string;
}

export interface PropertyRow {
  id: number;
  owner: Owner;
  label: string;
  valueInr: number;
  asOf: string;
}

export interface PlanRow {
  assetClass: AssetClass;
  benchmarkRatePct: number;
  targetPct: number;
  monthly: number;
}

export interface FYRow {
  fy: number;
  label: string;
  me: number;
  partner: number;
  family: number;
  isCurrent: boolean;
  isFuture: boolean;
  toDate: { me: number; partner: number; family: number } | null;
}

export interface Milestone {
  id: number;
  label: string;
  amountInr: number;
}

export interface ClassSummary {
  assetClass: AssetClass;
  valueInr: number;
  pct: number;
  targetPct: number;
  driftPct: number;
  toMoveInr: number;
  benchmarkRatePct: number;
  xirr: number | null;
}

export interface Model {
  names: Record<Owner, string>;
  owner: OwnerFilter;
  today: string;
  market: MarketData;
  fds: FDRow[];
  india: HoldingRow[];
  us: HoldingRow[];
  gold: GoldRow[];
  cash: CashRow[];
  property: PropertyRow[];
  classes: ClassSummary[];
  liquidNetWorth: number;
  propertyValue: number;
  includeProperty: boolean;
  netWorth: number; // liquid + property if included
  dayChangeInr: number;
  dayChangePct: number | null;
  xirrAll: number | null;
  blendedBenchmarkPct: number | null;
  benchmarkGapInr: number | null;
  fyRows: FYRow[];
  plan: PlanRow[];
  milestones: Milestone[];
  history: { date: string; value: number }[];
  alerts: { fdId: number; bank: string; owner: Owner; daysLeft: number; matured: boolean; amount: number }[];
  hasDemo: boolean;
  isEmpty: boolean;
}
