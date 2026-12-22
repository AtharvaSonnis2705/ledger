// Background jobs that run only while Ledger is unlocked:
// price refresh on a schedule (IST), FD maturity notifications, daily snapshot.
import "server-only";
import cron, { type ScheduledTask } from "node-cron";
import notifier from "node-notifier";
import { getDb, hooks, isUnlocked, withLedger, type Ledger } from "./db";
import { daysBetween, todayIST } from "./finance/dates";
import { DEMO, OFFLINE } from "./mode";
import { getSetting, loadNames, writeSnapshot } from "./model";
import { possessive } from "./people";
import { refreshPrices } from "./prices/refresh";

interface Jobs {
  tasks: ScheduledTask[];
  alertTimer: NodeJS.Timeout;
}
const g = globalThis as unknown as { __ledgerJobs?: { registered: boolean; byLedger: Map<string, Jobs> } };
const jobs = (g.__ledgerJobs ??= { registered: false, byLedger: new Map() });

/** Sends at most one notification per FD per threshold. Never includes amounts. */
export function checkFdAlerts(notify = true): number {
  if (DEMO || !isUnlocked()) return 0;
  const names = loadNames();
  const db = getDb();
  const today = todayIST();
  const thresholds = getSetting("alert_days", "30,7,1")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => b - a);
  const fds = db.prepare("SELECT id, owner, bank, maturity_date FROM fds WHERE status='active'").all() as {
    id: number;
    owner: "me" | "partner";
    bank: string;
    maturity_date: string;
  }[];
  const sent = db.prepare("SELECT 1 FROM alerts_sent WHERE fd_id=? AND kind=?");
  const mark = db.prepare("INSERT OR IGNORE INTO alerts_sent (fd_id, kind) VALUES (?,?)");
  let count = 0;
  for (const fd of fds) {
    const left = daysBetween(today, fd.maturity_date);
    const due = left <= 0 ? ["m0"] : thresholds.filter((t) => left <= t).map((t) => `d${t}`);
    const fresh = due.filter((k) => !sent.get(fd.id, k));
    if (!fresh.length) continue;
    for (const k of due) mark.run(fd.id, k);
    const msg =
      left <= 0
        ? `${possessive(names[fd.owner])} ${fd.bank} FD has matured. Decide what to do with it.`
        : `${possessive(names[fd.owner])} ${fd.bank} FD matures in ${left} day${left === 1 ? "" : "s"}.`;
    if (notify) {
      try {
        notifier.notify({ title: "Ledger · FD maturity", message: msg, sound: false });
      } catch {
        /* notifications are best effort */
      }
    }
    count++;
  }
  return count;
}

async function refreshAndSnapshot() {
  if (!isUnlocked()) return;
  try {
    await refreshPrices();
  } catch (e) {
    console.error("[ledger] refresh failed", e);
  }
  if (isUnlocked()) {
    writeSnapshot();
    checkFdAlerts();
  }
}

/** Runs inside the ledger's context, right after it unlocks. */
function start(ledger: Ledger) {
  writeSnapshot();
  if (DEMO) return; // no schedule, notifications or outbound requests on a public server
  stop(ledger);

  // Timers fire outside any request, so each one re-enters its own ledger explicitly.
  const run = (fn: () => unknown) => () => void withLedger(ledger, fn);
  const tz = { timezone: "Asia/Kolkata" };
  const alertTimer = setInterval(run(() => checkFdAlerts()), 60 * 60_000);
  alertTimer.unref?.();
  jobs.byLedger.set(ledger.id, {
    alertTimer,
    tasks: OFFLINE
      ? []
      : [
          cron.schedule("15 16 * * 1-5", run(refreshAndSnapshot), tz), // India close
          cron.schedule("0 22 * * 1-5", run(refreshAndSnapshot), tz), // AMFI NAVs are out by ~21:30
          cron.schedule("30 4 * * 2-6", run(refreshAndSnapshot), tz), // US close
        ],
  });

  // Alerts now, and a refresh if prices are older than 12 hours.
  checkFdAlerts();
  const fresh = getDb().prepare("SELECT 1 FROM market WHERE fetched_at > datetime('now','-12 hours') LIMIT 1").get();
  if (!fresh && !OFFLINE) void refreshAndSnapshot();
}

function stop(ledger: Ledger) {
  const j = jobs.byLedger.get(ledger.id);
  if (!j) return;
  for (const t of j.tasks) t.stop();
  clearInterval(j.alertTimer);
  jobs.byLedger.delete(ledger.id);
}

export function registerJobs() {
  if (jobs.registered) return;
  jobs.registered = true;
  hooks.onUnlock.push(start);
  hooks.onLock.push(stop);
}
