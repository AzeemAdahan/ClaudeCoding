import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;
type P = string | number | null | bigint | Uint8Array | undefined | boolean;
const norm = (p: P[]) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v)) as (string | number | null | bigint | Uint8Array)[];

export const all = <T = any>(db: DB, sql: string, ...p: P[]): T[] => db.prepare(sql).all(...norm(p)) as T[];
export const get = <T = any>(db: DB, sql: string, ...p: P[]): T | undefined => db.prepare(sql).get(...norm(p)) as T | undefined;
export const run = (db: DB, sql: string, ...p: P[]) => {
  const r = db.prepare(sql).run(...norm(p));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};

let depth = 0;
export function tx<T>(db: DB, fn: () => T): T {
  if (depth > 0) return fn();
  db.exec('BEGIN');
  depth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

const SCHEMA = `
create table if not exists users (
  id integer primary key autoincrement,
  name text not null default 'You',
  is_demo integer not null default 0,
  currency text not null default 'USD',
  created_at text not null default (datetime('now'))
);
create table if not exists sessions (
  token_hash text primary key,
  user_id integer not null references users(id) on delete cascade,
  expires_at integer not null,
  created_at text not null default (datetime('now'))
);
create table if not exists plaid_items (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  item_id text not null unique,
  institution_id text,
  institution_name text,
  access_token_enc text not null,
  cursor text,
  status text not null default 'ok',
  error text,
  last_synced_at text,
  created_at text not null default (datetime('now'))
);
create table if not exists accounts (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  item_id integer references plaid_items(id) on delete cascade,
  plaid_account_id text,
  name text not null,
  official_name text,
  institution text,
  type text not null default 'checking',
  subtype text,
  mask text,
  balance integer not null default 0,
  available integer,
  currency text not null default 'USD',
  is_manual integer not null default 0,
  is_hidden integer not null default 0,
  in_networth integer not null default 1,
  fingerprint text,
  sort integer not null default 0,
  created_at text not null default (datetime('now')),
  unique (user_id, plaid_account_id)
);
create table if not exists account_snapshots (
  account_id integer not null references accounts(id) on delete cascade,
  date text not null,
  balance integer not null,
  primary key (account_id, date)
);
create table if not exists categories (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('income','expense','transfer')),
  color text not null default '#8b95a7',
  icon text not null default 'tag',
  sort integer not null default 0,
  unique (user_id, name)
);
create table if not exists transactions (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  account_id integer not null references accounts(id) on delete cascade,
  plaid_id text,
  date text not null,
  amount integer not null,
  name text not null,
  merchant text not null,
  category_id integer references categories(id) on delete set null,
  category_locked integer not null default 0,
  notes text not null default '',
  tags text not null default '',
  pending integer not null default 0,
  is_manual integer not null default 0,
  excluded integer not null default 0,
  recurring_id integer,
  created_at text not null default (datetime('now')),
  unique (user_id, plaid_id)
);
create index if not exists idx_tx_user_date on transactions(user_id, date);
create index if not exists idx_tx_cat on transactions(user_id, category_id);
create index if not exists idx_tx_acct on transactions(account_id, date);
create index if not exists idx_tx_merchant on transactions(user_id, merchant);
create table if not exists rules (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  field text not null default 'merchant' check (field in ('merchant','name')),
  op text not null default 'contains' check (op in ('contains','equals','starts')),
  pattern text not null,
  category_id integer references categories(id) on delete cascade,
  rename_to text,
  sort integer not null default 0
);
create table if not exists budgets (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  category_id integer not null references categories(id) on delete cascade,
  amount integer not null,
  unique (user_id, category_id)
);
create table if not exists recurring (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  name text not null,
  kind text not null default 'bill' check (kind in ('bill','subscription','income')),
  amount integer not null,
  prev_amount integer,
  frequency text not null default 'monthly' check (frequency in ('weekly','biweekly','monthly','quarterly','yearly')),
  next_due text not null,
  last_paid text,
  category_id integer references categories(id) on delete set null,
  account_id integer references accounts(id) on delete set null,
  match_pattern text,
  status text not null default 'active' check (status in ('active','paused','cancelled','dismissed')),
  auto_detected integer not null default 0,
  url text,
  notes text not null default '',
  created_at text not null default (datetime('now'))
);
create table if not exists goals (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  name text not null,
  target integer not null,
  saved integer not null default 0,
  target_date text,
  color text not null default '#257de0',
  icon text not null default 'target',
  archived integer not null default 0,
  created_at text not null default (datetime('now'))
);
create table if not exists goal_entries (
  id integer primary key autoincrement,
  goal_id integer not null references goals(id) on delete cascade,
  date text not null,
  amount integer not null,
  note text not null default ''
);
create table if not exists dashboards (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  name text not null,
  icon text not null default 'layout-dashboard',
  sort integer not null default 0,
  created_at text not null default (datetime('now'))
);
create table if not exists plan_items (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  title text not null,
  note text not null default '',
  icon text not null default 'check',
  period text not null default 'daily' check (period in ('daily','weekly','monthly','once')),
  day integer,
  due_date text,
  time_of_day text not null default 'anytime' check (time_of_day in ('morning','afternoon','evening','anytime')),
  goal_id integer references goals(id) on delete set null,
  amount integer,
  archived integer not null default 0,
  sort integer not null default 0,
  created_at text not null default (datetime('now'))
);
create table if not exists plan_checks (
  item_id integer not null references plan_items(id) on delete cascade,
  period_key text not null,
  ref integer,
  checked_at text not null default (datetime('now')),
  primary key (item_id, period_key)
);
create table if not exists ious (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  person text not null,
  amount integer not null,
  note text not null default '',
  date text not null,
  settled integer not null default 0,
  created_at text not null default (datetime('now'))
);
create table if not exists trips (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  name text not null,
  destination text not null default '',
  start_date text not null,
  end_date text not null,
  budget integer not null default 0,
  travelers integer not null default 1,
  icon text not null default 'plane',
  color text not null default '#2a6fdb',
  notes text not null default '',
  created_at text not null default (datetime('now'))
);
create table if not exists trip_lines (
  id integer primary key autoincrement,
  trip_id integer not null references trips(id) on delete cascade,
  category text not null,
  planned integer not null default 0,
  unique (trip_id, category)
);
create table if not exists trip_people (
  id integer primary key autoincrement,
  trip_id integer not null references trips(id) on delete cascade,
  name text not null,
  is_me integer not null default 0,
  sort integer not null default 0
);
create table if not exists trip_expenses (
  id integer primary key autoincrement,
  trip_id integer not null references trips(id) on delete cascade,
  tx_id integer references transactions(id) on delete cascade,
  date text not null,
  merchant text not null,
  amount integer not null,
  paid_by integer not null references trip_people(id) on delete cascade,
  trip_cat text not null default 'Other',
  mode text not null default 'equal',
  note text not null default '',
  created_at text not null default (datetime('now'))
);
create index if not exists idx_trip_exp_trip on trip_expenses(trip_id);
create index if not exists idx_trip_exp_tx on trip_expenses(tx_id);
create table if not exists trip_shares (
  expense_id integer not null references trip_expenses(id) on delete cascade,
  person_id integer not null references trip_people(id) on delete cascade,
  amount integer not null,
  primary key (expense_id, person_id)
);
create table if not exists trip_payments (
  id integer primary key autoincrement,
  trip_id integer not null references trips(id) on delete cascade,
  from_person integer not null references trip_people(id) on delete cascade,
  to_person integer not null references trip_people(id) on delete cascade,
  amount integer not null,
  date text not null,
  note text not null default ''
);
create table if not exists receipts (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  tx_id integer not null references transactions(id) on delete cascade,
  mime text not null default 'image/jpeg',
  thumb text not null default '',
  data text not null,
  created_at text not null default (datetime('now'))
);
create index if not exists idx_receipts_tx on receipts(tx_id);
create table if not exists day_notes (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  date text not null,
  note text not null,
  unique (user_id, date)
);
create table if not exists widgets (
  id integer primary key autoincrement,
  dashboard_id integer not null references dashboards(id) on delete cascade,
  type text not null,
  title text not null default '',
  config text not null default '{}',
  span integer not null default 6,
  sort integer not null default 0
);
`;

/** Add a column to an existing database if it isn't there yet. */
function ensureColumn(db: DB, table: string, column: string, ddl: string) {
  const cols = db.prepare(`pragma table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`alter table ${table} add column ${column} ${ddl}`);
}

export function openDb(path: string): DB {
  const db = new DatabaseSync(path);
  db.exec('pragma journal_mode = WAL; pragma foreign_keys = ON; pragma busy_timeout = 5000;');
  db.exec(SCHEMA);
  ensureColumn(db, 'users', 'passcode_hash', 'text');
  ensureColumn(db, 'users', 'onboarded', 'integer not null default 1');
  ensureColumn(db, 'users', 'capture_hash', 'text');
  ensureColumn(db, 'users', 'capture_account_id', 'integer');
  ensureColumn(db, 'transactions', 'needs_review', 'integer not null default 0');
  ensureColumn(db, 'accounts', 'apr', 'real not null default 0');
  ensureColumn(db, 'accounts', 'min_payment', 'integer not null default 0');
  ensureColumn(db, 'budgets', 'rollover', 'integer not null default 0');
  ensureColumn(db, 'transactions', 'trip_id', 'integer');
  ensureColumn(db, 'transactions', 'trip_cat', 'text');
  ensureColumn(db, 'transactions', 'cat_source', 'text');
  ensureColumn(db, 'accounts', 'credit_limit', 'integer not null default 0');
  ensureColumn(db, 'accounts', 'statement_day', 'integer');
  ensureColumn(db, 'accounts', 'savings_target', 'integer');
  ensureColumn(db, 'recurring', 'auto_post', 'integer not null default 0');
  ensureColumn(db, 'accounts', 'due_day', 'integer');
  ensureColumn(db, 'accounts', 'rewards_rate', 'real not null default 0');
  return db;
}
