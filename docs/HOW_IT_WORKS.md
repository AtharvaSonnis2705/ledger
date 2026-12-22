# How it works

## Encryption

**From passphrase to key.** The passphrase and a random 16-byte salt go through scrypt, which produces a 256-bit key. scrypt is slow on purpose and needs 128 MB of memory per attempt, which makes large-scale guessing expensive. The salt isn't secret. It makes the same passphrase give a different key in every ledger.

**From key to file.** SQLCipher encrypts every page of the SQLite file with AES-256 and authenticates it, so a wrong key or a modified page fails instead of returning bad data. No password hash is stored: the check is whether the database opens.

**Changing the passphrase** makes a new salt and key and re-encrypts the file. The new salt is written to a second file first, so a crash midway can't leave a database that no salt opens.

**What this doesn't do.** This is encryption at rest, not end-to-end encryption. The server has the key while a ledger is open. Doing it end to end would mean running SQLite and all the calculations in the browser.

## Keeping visitors apart

The local app only ever had one ledger, so the database handle was a global. On a public server, that would show every visitor the same data.

Each visitor now has their own ledger: folder, database, salt and key. A request reaches one in three steps:

1. The session cookie is hashed and looked up. That gives exactly one ledger, or nothing.
2. The page or action runs inside `withLedger(ledger, …)`, which uses Node's `AsyncLocalStorage`. The ledger follows that request through every `await`, however many requests overlap.
3. `getDb()` reads the ledger from that context. **Without one, it throws.** Forgetting a session check breaks a page. It can't show someone else's data.

The browser tests open two visitors, write to both at the same moment, send 40 overlapping requests, and check that no response contains the other's data.

## XIRR

A simple percentage gain ignores time: 20% in one year and 20% in five years are very different. XIRR is the yearly rate `r` at which all the dated cash flows balance out:

```
Σ amount / (1 + r)^(days / 365) = 0
```

Money invested is negative. Sales, dividends and today's value are positive. There's no formula for `r`, so the code uses Newton's method and falls back to bisection when that doesn't settle. A unit test checks it against the example in Excel's documentation.

Holdings under a year old show "<1 yr" instead, because annualising a short gain exaggerates it.

## Fixed deposit interest

Indian banks compound quarterly and pay simple interest on the days left over. Terms up to 180 days earn simple interest only. Interest for a financial year is the value on 1 April minus the value a year earlier, so the years always add up to the total.

## Simulator

Each month, every asset grows at its own rate, SIPs are added, and living costs are withdrawn in the order you choose. Withdrawals rise with inflation. If the money runs out, the unpaid part is recorded as a shortfall. Balances never go negative.

It assumes steady returns and ignores tax, so use it to compare scenarios, not to predict.
