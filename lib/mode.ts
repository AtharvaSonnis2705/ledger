// Ledger runs in one of two modes from the same code:
//   local (default)  one encrypted ledger on your own machine, reachable only on 127.0.0.1
//   demo             a public server where every visitor gets an isolated, short-lived ledger
import "server-only";

export const DEMO = process.env.LEDGER_MODE === "demo";

/** No outbound requests: tests, and the public demo (which uses frozen sample prices). */
export const OFFLINE = DEMO || process.env.LEDGER_OFFLINE === "1";

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v && Number.isFinite(n) && n > 0 ? n : fallback;
};

export const DEMO_LIMITS = {
  /** A visitor's ledger is deleted this long after it was created. */
  ttlMs: num(process.env.LEDGER_DEMO_TTL_MINUTES, 60) * 60_000,
  /** Ledgers that can exist at once. */
  maxLedgers: num(process.env.LEDGER_DEMO_MAX_LEDGERS, 60),
  /** New ledgers per IP address per hour. */
  perIpPerHour: num(process.env.LEDGER_DEMO_PER_IP_HOUR, 12),
  /** Database size cap, in 4 KB pages (8 MB). */
  maxDbPages: 2048,
  maxImportChars: 300_000,
};

/** Public host names served over HTTPS. Loopback hosts use plain http. */
const publicHosts = (process.env.LEDGER_PUBLIC_HOST ?? process.env.RAILWAY_PUBLIC_DOMAIN ?? "").split(",").map((h) => h.trim()).filter(Boolean);
export const SECURE_COOKIES = DEMO && publicHosts.length > 0 && !publicHosts.every((h) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h));
