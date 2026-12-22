// Schema migrations. Each entry runs once, in order, tracked by PRAGMA user_version.
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE fds (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL CHECK (owner IN ('me','partner')),
    bank TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    principal REAL NOT NULL CHECK (principal > 0),
    rate_pct REAL NOT NULL CHECK (rate_pct >= 0 AND rate_pct < 50),
    start_date TEXT NOT NULL,
    maturity_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','withdrawn')),
    notes TEXT NOT NULL DEFAULT '',
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (maturity_date > start_date)
  );

  CREATE TABLE instruments (
    id INTEGER PRIMARY KEY,
    symbol TEXT NOT NULL,
    exchange TEXT NOT NULL CHECK (exchange IN ('NSE','BSE','US','AMFI')),
    name TEXT NOT NULL,
    asset_class TEXT NOT NULL CHECK (asset_class IN ('in_stock','mf','us')),
    kind TEXT NOT NULL DEFAULT 'stock' CHECK (kind IN ('stock','etf','mf')),
    currency TEXT NOT NULL CHECK (currency IN ('INR','USD')),
    UNIQUE (symbol, exchange)
  );

  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL CHECK (owner IN ('me','partner')),
    instrument_id INTEGER NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    date TEXT,
    type TEXT NOT NULL CHECK (type IN ('buy','sell','dividend')),
    qty REAL NOT NULL DEFAULT 0,
    price REAL NOT NULL DEFAULT 0,
    fees REAL NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    ext_id TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX tx_owner_instr ON transactions(owner, instrument_id);
  CREATE UNIQUE INDEX tx_ext ON transactions(source, ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE gold_holdings (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL CHECK (owner IN ('me','partner')),
    description TEXT NOT NULL,
    grams REAL NOT NULL CHECK (grams > 0),
    purchase_date TEXT,
    purchase_price_inr REAL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE cash_accounts (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL CHECK (owner IN ('me','partner')),
    label TEXT NOT NULL,
    balance REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR','USD')),
    updated_at TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE property (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL CHECK (owner IN ('me','partner')),
    label TEXT NOT NULL,
    value_inr REAL NOT NULL,
    as_of TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE prices (
    instrument_id INTEGER NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    close REAL NOT NULL,
    prev_close REAL,
    source TEXT NOT NULL,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (instrument_id, date)
  );

  CREATE TABLE market (
    key TEXT NOT NULL,
    date TEXT NOT NULL,
    value REAL NOT NULL,
    prev REAL,
    source TEXT NOT NULL,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (key, date)
  );

  CREATE TABLE snapshots (
    date TEXT NOT NULL,
    owner TEXT NOT NULL,
    asset_class TEXT NOT NULL,
    value_inr REAL NOT NULL,
    PRIMARY KEY (date, owner, asset_class)
  );

  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE asset_class_plan (
    asset_class TEXT PRIMARY KEY,
    benchmark_rate_pct REAL NOT NULL,
    target_pct REAL NOT NULL,
    monthly_contribution REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE milestones (id INTEGER PRIMARY KEY, label TEXT NOT NULL, amount_inr REAL NOT NULL);

  CREATE TABLE alerts_sent (
    fd_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (fd_id, kind)
  );

  INSERT INTO asset_class_plan VALUES
    ('fd', 6.25, 35, 0),
    ('in_stock', 12, 20, 0),
    ('mf', 12, 10, 0),
    ('us', 12, 25, 0),
    ('gold', 8, 5, 0),
    ('cash', 3, 5, 0);

  INSERT INTO milestones (label, amount_inr) VALUES ('₹50 lakh', 5000000), ('₹1 crore', 10000000);

  INSERT INTO settings VALUES
    ('gold_premium_pct', '6'),
    ('idle_lock_minutes', '10'),
    ('alert_days', '30,7,1'),
    ('include_property', '0'),
    ('gold_override_inr_10g', '');
  `,
  // 2: holdings imported without a purchase cost (e.g. inherited shares on a demat statement).
  `ALTER TABLE transactions ADD COLUMN cost_known INTEGER NOT NULL DEFAULT 1;`,
];
