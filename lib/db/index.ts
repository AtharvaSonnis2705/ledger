// Encrypted SQLite (SQLCipher format). A ledger's key is held only in server memory while it is
// unlocked. Lock = close the database and forget the key. A server restart always starts locked.
//
// Isolation: every ledger is a separate Ledger object with its own folder, file, salt and key.
// Code never receives a "current database" from a global. It must run inside withLedger(), which
// only lib/auth.ts calls, after checking the session. Outside it, getDb() throws, so a missed
// check fails closed instead of reading someone else's data.
import "server-only";
import Database from "better-sqlite3-multiple-ciphers";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, scrypt as scryptCb } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { DEMO, DEMO_LIMITS } from "../mode";
import { MIGRATIONS } from "./schema";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

const DATA_ROOT = process.env.LEDGER_DATA_DIR || path.join(process.cwd(), "data");
const VISITORS_DIR = path.join(DATA_ROOT, "visitors");

const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const MIN_PASSPHRASE = 12;
const MAX_PASSPHRASE = 256;
const TOKEN_BYTES = 32;

export interface Ledger {
  readonly id: string;
  readonly dir: string;
  db: Database.Database | null;
  failures: number;
  blockedUntil: number;
  idleMs: number;
  /** Demo only: when this ledger is deleted. */
  expiresAt: number | null;
  /** Demo only: opened with "Try the demo", so nobody knows its random passphrase. */
  oneClick: boolean;
}

interface Session {
  ledger: Ledger;
  last: number;
}

type Hook = (ledger: Ledger) => void;

interface Registry {
  ledgers: Map<string, Ledger>;
  /** Keyed by SHA-256 of the cookie token, so the raw tokens aren't kept in memory. */
  sessions: Map<string, Session>;
  context: AsyncLocalStorage<Ledger>;
  onUnlock: Hook[];
  onLock: Hook[];
  watchdog: NodeJS.Timeout | null;
  kdfQueue: Promise<unknown>;
  kdfWaiting: number;
}

const g = globalThis as unknown as { __ledgerRegistry?: Registry };
const reg: Registry = (g.__ledgerRegistry ??= {
  ledgers: new Map(),
  sessions: new Map(),
  context: new AsyncLocalStorage<Ledger>(),
  onUnlock: [],
  onLock: [],
  watchdog: null,
  kdfQueue: Promise.resolve(),
  kdfWaiting: 0,
});

export const hooks = { onUnlock: reg.onUnlock, onLock: reg.onLock };

export class LockedError extends Error {
  constructor() {
    super("Ledger is locked");
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(TOKEN_BYTES).toString("base64url");
const dbPath = (l: Ledger) => path.join(l.dir, "ledger.db");
const saltPath = (l: Ledger) => path.join(l.dir, "salt");
const saltNewPath = (l: Ledger) => path.join(l.dir, "salt.new");

// ---------- Context ----------

/** Runs `fn` against one ledger. Call only after the session has been verified. */
export function withLedger<T>(ledger: Ledger, fn: () => T): T {
  return reg.context.run(ledger, fn);
}

export function currentLedger(): Ledger {
  const l = reg.context.getStore();
  if (!l) throw new LockedError();
  return l;
}

export function getDb(): Database.Database {
  const { db } = currentLedger();
  if (!db) throw new LockedError();
  return db;
}

export function isUnlocked(): boolean {
  return !!reg.context.getStore()?.db;
}

/** A file inside the current ledger's folder. */
export function ledgerFile(name: string): string {
  return path.join(currentLedger().dir, name);
}

// ---------- Which ledger ----------

function blankLedger(id: string, dir: string): Ledger {
  return { id, dir, db: null, failures: 0, blockedUntil: 0, idleMs: 10 * 60_000, expiresAt: null, oneClick: false };
}

/** Local mode has exactly one ledger. In the demo, the visitor cookie picks theirs. */
export function findLedger(visitorToken: string | undefined): Ledger | null {
  startWatchdog();
  if (!DEMO) {
    let l = reg.ledgers.get("local");
    if (!l) reg.ledgers.set("local", (l = blankLedger("local", DATA_ROOT)));
    return l;
  }
  if (!visitorToken) return null;
  const l = reg.ledgers.get(sha256(visitorToken));
  if (!l) return null;
  if (l.expiresAt !== null && Date.now() > l.expiresAt) {
    destroyLedger(l);
    return null;
  }
  return l;
}

/** Demo only: a new, empty ledger folder for one visitor. The folder name is a hash, never user input. */
export function createVisitorLedger(oneClick: boolean): { ledger: Ledger; visitorToken: string } | null {
  if (!DEMO) return null;
  startWatchdog();
  sweep();
  if (reg.ledgers.size >= DEMO_LIMITS.maxLedgers) {
    // Full: make room by dropping the oldest ledger nobody has open.
    const open = new Set([...reg.sessions.values()].map((s) => s.ledger));
    const idle = [...reg.ledgers.values()].filter((l) => !open.has(l)).sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0))[0];
    if (!idle) return null;
    destroyLedger(idle);
  }
  const visitorToken = newToken();
  const id = sha256(visitorToken);
  const ledger = blankLedger(id, path.join(VISITORS_DIR, id));
  ledger.expiresAt = Date.now() + DEMO_LIMITS.ttlMs;
  ledger.oneClick = oneClick;
  reg.ledgers.set(id, ledger);
  return { ledger, visitorToken };
}

/** Closes a demo ledger and deletes its files. */
export function destroyLedger(l: Ledger) {
  lockLedger(l);
  if (!DEMO) return; // never delete a real, local ledger
  reg.ledgers.delete(l.id);
  fs.rmSync(l.dir, { recursive: true, force: true });
}

export function isInitialized(l: Ledger): boolean {
  return fs.existsSync(saltPath(l)) && fs.existsSync(dbPath(l));
}

// ---------- Encryption ----------

/**
 * scrypt uses 128 MB per call. Running one at a time keeps a small server from running out of
 * memory when several people unlock at once.
 */
async function deriveKey(passphrase: string, salt: Buffer): Promise<string> {
  if (reg.kdfWaiting >= 20) throw new BusyError();
  reg.kdfWaiting++;
  const run = reg.kdfQueue.then(() => scrypt(passphrase.normalize("NFKC"), salt, 32, SCRYPT));
  reg.kdfQueue = run.catch(() => undefined);
  try {
    return (await run).toString("hex");
  } finally {
    reg.kdfWaiting--;
  }
}

class BusyError extends Error {
  constructor() {
    super("Lots of people are here right now. Try again in a few seconds.");
  }
}

function keyed(file: string, hexKey: string): Database.Database {
  const db = new Database(file);
  try {
    db.pragma(`cipher='sqlcipher'`);
    db.pragma(`legacy=4`);
    db.pragma(`key='${hexKey}'`);
    // Throws "file is not a database" when the key is wrong.
    db.prepare("SELECT count(*) FROM sqlite_master").get();
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

function openWithKey(l: Ledger, hexKey: string): Database.Database {
  const db = keyed(dbPath(l), hexKey);
  db.pragma("journal_mode = DELETE"); // single file on disk: simpler, encrypted backups
  db.pragma("foreign_keys = ON");
  if (DEMO) db.pragma(`max_page_count = ${DEMO_LIMITS.maxDbPages}`);
  return db;
}

function migrate(db: Database.Database) {
  const version = db.pragma("user_version", { simple: true }) as number;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

// ---------- Sessions ----------

function startSession(ledger: Ledger): string {
  const token = newToken();
  reg.sessions.set(sha256(token), { ledger, last: Date.now() });
  return token;
}

function hasSessions(l: Ledger): boolean {
  for (const s of reg.sessions.values()) if (s.ledger === l) return true;
  return false;
}

/** The ledger this session token unlocks, or null. Refreshes the idle timer. */
export function sessionLedger(token: string | undefined, refresh = true): Ledger | null {
  if (!token) return null;
  const key = sha256(token);
  const s = reg.sessions.get(key);
  if (!s || !s.ledger.db) return null;
  const now = Date.now();
  if (s.ledger.expiresAt !== null && now > s.ledger.expiresAt) {
    destroyLedger(s.ledger);
    return null;
  }
  if (now - s.last > s.ledger.idleMs) {
    reg.sessions.delete(key);
    if (!hasSessions(s.ledger)) lockLedger(s.ledger);
    return null;
  }
  if (refresh) s.last = now;
  return s.ledger;
}

export function endSession(token: string | undefined) {
  if (!token) return;
  const key = sha256(token);
  const s = reg.sessions.get(key);
  if (!s) return;
  reg.sessions.delete(key);
  if (hasSessions(s.ledger)) return;
  // A one-click demo has a random passphrase nobody has seen: once locked, it can't be reopened.
  if (s.ledger.oneClick) destroyLedger(s.ledger);
  else lockLedger(s.ledger);
}

function sweep() {
  const now = Date.now();
  for (const [t, s] of reg.sessions) if (now - s.last > s.ledger.idleMs) reg.sessions.delete(t);
  for (const l of [...reg.ledgers.values()]) {
    if (l.expiresAt !== null && now > l.expiresAt) destroyLedger(l);
    else if (l.db && !hasSessions(l)) {
      if (l.oneClick) destroyLedger(l);
      else lockLedger(l);
    }
  }
}

function startWatchdog() {
  if (reg.watchdog) return;
  // Keys live only in memory, so visitor files left by a previous run can never be opened again.
  if (DEMO) fs.rmSync(VISITORS_DIR, { recursive: true, force: true });
  reg.watchdog = setInterval(sweep, 15_000);
  reg.watchdog.unref?.();
}

// ---------- Unlock / lock ----------

function afterUnlock(l: Ledger) {
  withLedger(l, () => {
    const row = getDb().prepare("SELECT value FROM settings WHERE key='idle_lock_minutes'").get() as { value: string } | undefined;
    setIdleMinutes(Number(row?.value ?? 10));
    for (const fn of reg.onUnlock) {
      try {
        fn(l);
      } catch (e) {
        console.error("[ledger] onUnlock hook failed", e);
      }
    }
  });
}

type OpenResult = { ok: true; token: string } | { ok: false; error: string; retryInMs?: number };

export async function setupPassphrase(l: Ledger, passphrase: string): Promise<OpenResult> {
  if (isInitialized(l)) return { ok: false, error: "Ledger is already set up. Unlock it instead." };
  if (passphrase.length < MIN_PASSPHRASE) return { ok: false, error: `Use at least ${MIN_PASSPHRASE} characters.` };
  if (passphrase.length > MAX_PASSPHRASE) return { ok: false, error: `Use at most ${MAX_PASSPHRASE} characters.` };
  const salt = randomBytes(16);
  let key: string;
  try {
    key = await deriveKey(passphrase, salt);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (isInitialized(l)) return { ok: false, error: "Ledger is already set up. Unlock it instead." };
  fs.mkdirSync(l.dir, { recursive: true, mode: 0o700 });
  fs.rmSync(dbPath(l), { force: true });
  const db = openWithKey(l, key);
  migrate(db);
  fs.writeFileSync(saltPath(l), salt, { mode: 0o600 });
  fs.chmodSync(dbPath(l), 0o600);
  l.db = db;
  l.failures = 0;
  const token = startSession(l);
  afterUnlock(l);
  return { ok: true, token };
}

export async function unlock(l: Ledger, passphrase: string): Promise<OpenResult> {
  const now = Date.now();
  if (now < l.blockedUntil) return { ok: false, error: "Too many attempts. Wait a moment.", retryInMs: l.blockedUntil - now };
  if (!isInitialized(l)) return { ok: false, error: "Ledger isn't set up yet." };

  // Count the attempt before the slow part, so parallel guesses can't slip past the limit.
  l.failures += 1;
  if (l.failures >= 5) l.blockedUntil = Date.now() + Math.min(15 * 60_000, 2 ** (l.failures - 5) * 30_000);
  if (passphrase.length > MAX_PASSPHRASE) return { ok: false, error: "That passphrase didn't work." };

  const salts = [saltPath(l), saltNewPath(l)].filter((p) => fs.existsSync(p)).map((p) => ({ p, salt: fs.readFileSync(p) }));
  for (const { p, salt } of salts) {
    let key: string;
    try {
      key = await deriveKey(passphrase, salt);
    } catch (e) {
      l.failures -= 1; // the server was busy: not a wrong guess
      return { ok: false, error: (e as Error).message };
    }
    try {
      if (l.db) {
        // Already unlocked by another tab: verify the passphrase by opening a second handle.
        openWithKey(l, key).close();
      } else {
        const db = openWithKey(l, key);
        migrate(db);
        l.db = db;
      }
    } catch {
      continue; // try the next salt
    }
    // A finished passphrase change leaves salt.new behind if we crashed mid-way: settle it.
    if (p === saltNewPath(l)) fs.renameSync(saltNewPath(l), saltPath(l));
    else fs.rmSync(saltNewPath(l), { force: true });
    l.failures = 0;
    l.blockedUntil = 0;
    const token = startSession(l);
    afterUnlock(l);
    return { ok: true, token };
  }
  return { ok: false, error: "That passphrase didn't work." };
}

export function lockLedger(l: Ledger) {
  for (const fn of reg.onLock) {
    try {
      fn(l);
    } catch {
      /* ignore */
    }
  }
  for (const [t, s] of reg.sessions) if (s.ledger === l) reg.sessions.delete(t);
  try {
    l.db?.close();
  } catch {
    /* ignore */
  }
  l.db = null;
}

/** Applies to the current ledger. */
export function setIdleMinutes(mins: number) {
  currentLedger().idleMs = Math.max(1, Math.min(240, Number.isFinite(mins) ? mins : 10)) * 60_000;
}

export async function changePassphrase(current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  const l = currentLedger();
  if (next.length < MIN_PASSPHRASE) return { ok: false, error: `Use at least ${MIN_PASSPHRASE} characters.` };
  if (next.length > MAX_PASSPHRASE || current.length > MAX_PASSPHRASE) return { ok: false, error: `Use at most ${MAX_PASSPHRASE} characters.` };
  const curKey = await deriveKey(current, fs.readFileSync(saltPath(l)));
  try {
    openWithKey(l, curKey).close();
  } catch {
    return { ok: false, error: "Current passphrase is wrong." };
  }
  const newSalt = randomBytes(16);
  const newKey = await deriveKey(next, newSalt);
  fs.writeFileSync(saltNewPath(l), newSalt, { mode: 0o600 });
  getDb().pragma(`rekey='${newKey}'`);
  fs.renameSync(saltNewPath(l), saltPath(l));
  return { ok: true };
}

// ---------- Backup ----------

/** Encrypted backup: raw (already encrypted) DB bytes + salt. Useless without the passphrase. */
export function exportBackup(): Buffer {
  getDb(); // must be unlocked
  const l = currentLedger();
  return Buffer.from(
    JSON.stringify({
      format: "ledgerbackup",
      version: 1,
      created: new Date().toISOString(),
      salt: fs.readFileSync(saltPath(l)).toString("base64"),
      db: fs.readFileSync(dbPath(l)).toString("base64"),
    }),
  );
}

export async function restoreBackup(file: Buffer, passphrase: string): Promise<{ ok: boolean; error?: string }> {
  if (DEMO) return { ok: false, error: "Restoring is turned off in the demo." };
  const l = currentLedger();
  let payload: { format?: string; salt?: string; db?: string };
  try {
    payload = JSON.parse(file.toString("utf8"));
  } catch {
    return { ok: false, error: "That isn't a Ledger backup file." };
  }
  if (payload.format !== "ledgerbackup" || !payload.salt || !payload.db) return { ok: false, error: "That isn't a Ledger backup file." };
  const salt = Buffer.from(payload.salt, "base64");
  const tmp = path.join(l.dir, "restore-check.db");
  fs.writeFileSync(tmp, Buffer.from(payload.db, "base64"), { mode: 0o600 });
  try {
    keyed(tmp, await deriveKey(passphrase, salt)).close();
  } catch {
    fs.rmSync(tmp, { force: true });
    return { ok: false, error: "The passphrase doesn't open this backup." };
  }
  lockLedger(l);
  fs.renameSync(tmp, dbPath(l));
  fs.writeFileSync(saltPath(l), salt, { mode: 0o600 });
  return { ok: true };
}
