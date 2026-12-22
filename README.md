# Ledger

An encrypted net worth tracker for two people: fixed deposits, Indian and US stocks, mutual funds, gold, cash and property, in rupees and dollars.

**[Try the live demo](https://ledger-production-4eda5b08.up.railway.app)**. One click opens your own temporary ledger with made-up numbers.

![Ledger overview: net worth, trend and allocation against targets](public/demo/overview-light.webp)

## Why I built it

I wanted one place to see investments spread across banks, brokers and countries, without handing the full picture to another website. So Ledger runs on your own computer, and its database is encrypted with a passphrase only you know.

## What it does

- **Fixed deposits** the way Indian banks calculate them: quarterly compounding, simple interest for short terms, interest split by financial year, and a chart of when money frees up.
- **Stocks and funds** with profit, long-term status and XIRR (the yearly return that accounts for when you invested), compared with the return you expected.
- **India and US together**, converted at the current exchange rate.
- **Imports** from Zerodha, INDmoney (CSV or Excel) and bank demat statements. ISINs are matched to tickers locally.
- **Planning:** a goal calculator that solves for any one unknown, and a simulator with inflation, withdrawals and future SIPs.

## How it's built

Next.js 15, React 19, TypeScript, Tailwind CSS 4, and SQLite encrypted with SQLCipher. No ORM, no external database, no analytics.

```mermaid
flowchart LR
  B[Browser] -->|session cookie| M[Middleware<br/>host, origin, CSP]
  M --> S{Valid session?}
  S -->|no| U[Unlock screen]
  S -->|yes| W["withLedger(visitor's ledger)"]
  W --> E[Finance engine<br/>pure functions]
  W --> D[(That ledger's<br/>encrypted SQLite file)]
  U -->|passphrase| K[scrypt → key<br/>memory only]
  K --> D
```

The same code runs in two modes:

| | Run it yourself | Public demo |
|---|---|---|
| Ledgers | One, on your computer | One per visitor, isolated |
| Reachable from | `127.0.0.1` only | The internet, over HTTPS |
| Kept | Until you delete it | One hour |
| Prices | Fetched daily; only tickers are sent | Frozen samples; no outside requests |

[How it works](docs/HOW_IT_WORKS.md) explains the encryption, visitor isolation and return calculations. [SECURITY.md](SECURITY.md) lists what is protected and what isn't.

## Run it yourself

You need Node.js 22 or newer.

```bash
npm install
npm run build
npm start
```

Open <http://127.0.0.1:4777> and set a passphrase. If you lose it, the data can't be recovered.

## Tests

```bash
npm test        # 70 unit tests: FD interest, XIRR against Excel's example, goal solver, simulator, importers
npm run e2e     # 26 browser tests: 18 on the local app, 8 on the public demo, including visitor isolation
```

## How AI was used

I built this with Claude Code. I set the requirements and made the product decisions, and tested it against exports from my own brokers. Claude wrote most of the code and tests.

## Licence

[MIT](LICENSE). Ledger is a record-keeping tool, not financial advice.
