import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { findLedger, sessionLedger, withLedger, type Ledger } from "./db";
import { registerJobs } from "./jobs";
import { DEMO_LIMITS, SECURE_COOKIES } from "./mode";

// The __Host- prefix makes browsers refuse the cookie unless it is Secure, host-only and Path=/.
const name = (n: string) => (SECURE_COOKIES ? `__Host-${n}` : n);
const SESSION_COOKIE = name("ledger_session");
const VISITOR_COOKIE = name("ledger_visitor");
const COOKIE = { httpOnly: true, sameSite: "strict", path: "/", secure: SECURE_COOKIES } as const;

registerJobs();

/** For pages: run `fn` against this browser's unlocked ledger, or go to /unlock. */
export async function pageLedger<T>(fn: (ledger: Ledger) => T): Promise<T> {
  const ledger = sessionLedger(await readSessionCookie());
  if (!ledger) redirect("/unlock");
  return withLedger(ledger, () => fn(ledger));
}

/** For server actions and route handlers: run `fn` against the unlocked ledger, or throw LOCKED. */
export async function withSession<T>(fn: () => Promise<T>): Promise<T> {
  const ledger = sessionLedger(await readSessionCookie());
  if (!ledger) throw new Error("LOCKED");
  return withLedger(ledger, fn);
}

/** The ledger this browser may try to unlock (not necessarily unlocked). */
export async function browserLedger(): Promise<Ledger | null> {
  return findLedger((await cookies()).get(VISITOR_COOKIE)?.value);
}

export async function readSessionCookie(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, COOKIE);
}

export async function setVisitorCookie(token: string) {
  (await cookies()).set(VISITOR_COOKIE, token, { ...COOKIE, maxAge: Math.round(DEMO_LIMITS.ttlMs / 1000) });
}

export async function clearSessionCookie() {
  // Set with the same attributes: browsers ignore a __Host- deletion that isn't Secure.
  (await cookies()).set(SESSION_COOKIE, "", { ...COOKIE, maxAge: 0 });
}

// ---------- Demo rate limit ----------

const created = new Map<string, number[]>();

/** Limits how many demo ledgers one address can create per hour. */
export async function allowNewLedger(): Promise<boolean> {
  const h = await headers();
  // Railway sets x-real-ip itself. The last x-forwarded-for entry is the one our proxy added.
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",").pop()?.trim() ?? "unknown";
  const cutoff = Date.now() - 3_600_000;
  for (const [k, times] of created) if (times.every((t) => t < cutoff)) created.delete(k);
  const recent = (created.get(ip) ?? []).filter((t) => t >= cutoff);
  if (recent.length >= DEMO_LIMITS.perIpPerHour) return false;
  created.set(ip, [...recent, Date.now()]);
  return true;
}
