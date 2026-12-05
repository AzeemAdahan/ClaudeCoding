import { randomBytes } from 'node:crypto';
import { all, run, type DB } from './db.js';

/** Everything a deleted transaction takes with it, so a delete can be undone exactly. */
interface Snapshot { userId: number; at: number; tables: Record<string, Record<string, unknown>[]> }

const KEEP_MS = 10 * 60_000;
const bin = new Map<string, Snapshot>();

function sweep() {
  const cutoff = Date.now() - KEEP_MS;
  for (const [k, s] of bin) if (s.at < cutoff) bin.delete(k);
}

function insert(db: DB, table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  run(db, `insert into ${table} (${cols.join(',')}) values (${cols.map(() => '?').join(',')})`, ...cols.map((c) => row[c] as never));
}

/** Delete transactions (and their receipts and trip shares), keeping a copy for undo. Call inside a db transaction. */
export function trashTransactions(db: DB, userId: number, ids: number[]): { removed: number; token: string | null } {
  if (!ids.length) return { removed: 0, token: null };
  const ph = ids.map(() => '?').join(',');
  const txs = all<Record<string, unknown>>(db, `select * from transactions where user_id=? and id in (${ph})`, userId, ...ids);
  if (!txs.length) return { removed: 0, token: null };
  const own = txs.map((t) => t.id as number);
  const oph = own.map(() => '?').join(',');
  const expenses = all<Record<string, unknown>>(db, `select * from trip_expenses where tx_id in (${oph})`, ...own);
  const eids = expenses.map((e) => e.id as number);
  const shares = eids.length ? all<Record<string, unknown>>(db, `select * from trip_shares where expense_id in (${eids.map(() => '?').join(',')})`, ...eids) : [];
  const receipts = all<Record<string, unknown>>(db, `select * from receipts where tx_id in (${oph})`, ...own);

  // Hand entered transactions on a manual account moved its balance, so take that back out.
  const manual = all<{ id: number; amount: number; account_id: number }>(db,
    `select t.id, t.amount, t.account_id from transactions t join accounts a on a.id=t.account_id where t.id in (${oph}) and t.is_manual=1 and a.item_id is null`, ...own);
  for (const m of manual) run(db, 'update accounts set balance = balance - ? where id=?', m.amount, m.account_id);

  run(db, `delete from trip_expenses where tx_id in (${oph})`, ...own);
  run(db, `delete from receipts where tx_id in (${oph})`, ...own);
  run(db, `delete from transactions where id in (${oph})`, ...own);

  sweep();
  const token = randomBytes(16).toString('hex');
  bin.set(token, { userId, at: Date.now(), tables: { transactions: txs, trip_expenses: expenses, trip_shares: shares, receipts, _manual: manual as never } });
  return { removed: own.length, token };
}

/** Put deleted transactions back exactly as they were. Returns how many came back. */
export function restoreTransactions(db: DB, userId: number, token: string): number {
  const s = bin.get(token);
  if (!s || s.userId !== userId) return 0;
  bin.delete(token);
  let n = 0;
  for (const t of s.tables.transactions) {
    // The account may have been removed in the meantime.
    if (!all(db, 'select 1 from accounts where id=? and user_id=?', t.account_id as number, userId).length) continue;
    if (t.category_id != null && !all(db, 'select 1 from categories where id=?', t.category_id as number).length) t.category_id = null;
    insert(db, 'transactions', t); n++;
  }
  const back = new Set(s.tables.transactions.map((t) => t.id));
  const tripOk = (tid: unknown) => all(db, 'select 1 from trips where id=?', tid as number).length > 0;
  const okExp = new Set<unknown>();
  const personOk = (pid: unknown) => all(db, 'select 1 from trip_people where id=?', pid as number).length > 0;
  for (const e of s.tables.trip_expenses) if (back.has(e.tx_id) && tripOk(e.trip_id) && personOk(e.paid_by)) { insert(db, 'trip_expenses', e); okExp.add(e.id); }
  for (const sh of s.tables.trip_shares) if (okExp.has(sh.expense_id) && personOk(sh.person_id)) insert(db, 'trip_shares', sh);
  for (const r of s.tables.receipts) if (back.has(r.tx_id)) insert(db, 'receipts', r);
  for (const m of s.tables._manual as unknown as { id: number; amount: number; account_id: number }[]) if (back.has(m.id)) run(db, 'update accounts set balance = balance + ? where id=?', m.amount, m.account_id);
  return n;
}
