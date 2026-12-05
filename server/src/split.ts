/** Splitting trip costs between travelers. Every amount is whole cents, and shares always add up to the total. */
import { all, get, run, type DB } from './db.js';
import { HttpError } from './util.js';
import { KIND } from './sql.js';

export type SplitMode = 'equal' | 'exact' | 'percent';
export interface Person { id: number; name: string; is_me: number }

/** Share `total` cents by weight. Leftover cents go to the biggest remainders, so the parts always sum to the total. */
export function allocate(total: number, entries: { id: number; w: number }[]): Map<number, number> {
  const sumW = entries.reduce((s, e) => s + e.w, 0);
  const out = new Map<number, number>();
  if (!entries.length || sumW <= 0) return out;
  const parts = entries.map((e) => { const exact = (total * e.w) / sumW; return { id: e.id, base: Math.floor(exact), frac: exact - Math.floor(exact) }; });
  let left = total - parts.reduce((s, p) => s + p.base, 0);
  const order = [...parts].sort((a, b) => b.frac - a.frac);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left--) order[i].base++;
  for (const p of parts) out.set(p.id, p.base);
  return out;
}

export const peopleOf = (db: DB, tripId: number) => all<Person>(db, 'select id, name, is_me from trip_people where trip_id=? order by is_me desc, sort, id', tripId);

/** The row that stands for you on this trip. Created the first time it is needed. */
export function ensureMe(db: DB, tripId: number, userId: number): number {
  const me = get<{ id: number }>(db, 'select id from trip_people where trip_id=? and is_me=1', tripId);
  if (me) return me.id;
  const name = get<{ name: string }>(db, 'select name from users where id=?', userId)?.name || 'Me';
  const id = run(db, 'insert into trip_people (trip_id, name, is_me, sort) values (?,?,1,0)', tripId, name).id;
  syncTravelers(db, tripId);
  return id;
}

/** Keep the trip's traveler count in step with the people list. */
export function syncTravelers(db: DB, tripId: number) {
  const n = get<{ n: number }>(db, 'select count(*) n from trip_people where trip_id=?', tripId)?.n ?? 0;
  if (n > 0) run(db, 'update trips set travelers=? where id=?', Math.min(30, Math.max(1, n)), tripId);
}

export interface SplitInput { mode: SplitMode; people: { person_id: number; value?: number }[] }

/** Turn what the user typed into cents per person. Throws a plain message if the numbers do not add up. */
export function computeShares(db: DB, tripId: number, total: number, input: SplitInput): Map<number, number> {
  const valid = new Set(peopleOf(db, tripId).map((p) => p.id));
  const ids = [...new Set(input.people.map((p) => p.person_id))];
  if (!ids.length) throw new HttpError(400, 'Pick at least one person to split with');
  if (ids.some((i) => !valid.has(i))) throw new HttpError(400, 'Someone in that split is not on this trip');
  if (input.mode === 'equal') return allocate(total, ids.map((id) => ({ id, w: 1 })));
  const vals = new Map(input.people.map((p) => [p.person_id, p.value ?? 0]));
  if (input.mode === 'exact') {
    const sum = ids.reduce((s, i) => s + (vals.get(i) ?? 0), 0);
    if (sum !== total) throw new HttpError(400, `The amounts add up to ${(sum / 100).toFixed(2)} but the total is ${(total / 100).toFixed(2)}`);
    return new Map(ids.map((i) => [i, vals.get(i) ?? 0]));
  }
  const pct = ids.reduce((s, i) => s + (vals.get(i) ?? 0), 0);
  if (Math.abs(pct - 100) > 0.05) throw new HttpError(400, `The percentages add up to ${Math.round(pct * 10) / 10}, not 100`);
  return allocate(total, ids.map((id) => ({ id, w: vals.get(id) ?? 0 })));
}

export interface ExpenseInput { tripId: number; txId?: number | null; date: string; merchant: string; amount: number; paidBy: number; tripCat: string; note?: string; split: SplitInput }

/** Create the expense, or replace the split of the one already tied to this transaction. */
export function saveExpense(db: DB, x: ExpenseInput, expenseId?: number): number {
  const shares = computeShares(db, x.tripId, x.amount, x.split);
  let id = expenseId;
  if (!id && x.txId) id = get<{ id: number }>(db, 'select id from trip_expenses where tx_id=?', x.txId)?.id;
  if (id) {
    run(db, 'update trip_expenses set date=?, merchant=?, amount=?, paid_by=?, trip_cat=?, mode=?, note=? where id=?', x.date, x.merchant, x.amount, x.paidBy, x.tripCat, x.split.mode, x.note ?? '', id);
    run(db, 'delete from trip_shares where expense_id=?', id);
  } else {
    id = run(db, 'insert into trip_expenses (trip_id, tx_id, date, merchant, amount, paid_by, trip_cat, mode, note) values (?,?,?,?,?,?,?,?,?)',
      x.tripId, x.txId ?? null, x.date, x.merchant, x.amount, x.paidBy, x.tripCat, x.split.mode, x.note ?? '').id;
  }
  for (const [pid, amt] of shares) run(db, 'insert into trip_shares (expense_id, person_id, amount) values (?,?,?)', id, pid, amt);
  return id;
}

/** A transaction left the trip or was deleted: its split goes with it. */
export function forgetExpenseFor(db: DB, txIds: number[]) {
  if (!txIds.length) return;
  const ph = txIds.map(() => '?').join(',');
  run(db, `delete from trip_expenses where tx_id in (${ph})`, ...txIds);
}

/** The amount of a split transaction was edited. Keep everyone's share in the same proportions. */
export function rescaleExpense(db: DB, txId: number, newTotal: number) {
  const e = get<{ id: number; amount: number }>(db, 'select id, amount from trip_expenses where tx_id=?', txId);
  if (!e || e.amount === newTotal) return;
  const shares = all<{ person_id: number; amount: number }>(db, 'select person_id, amount from trip_shares where expense_id=?', e.id);
  const next = allocate(newTotal, shares.map((s) => ({ id: s.person_id, w: s.amount })));
  run(db, 'update trip_expenses set amount=? where id=?', newTotal, e.id);
  for (const [pid, amt] of next) run(db, 'update trip_shares set amount=? where expense_id=? and person_id=?', amt, e.id, pid);
}

export interface Balance { person_id: number; name: string; is_me: number; paid: number; share: number; sent: number; received: number; net: number }
export interface Settle { from: number; to: number; amount: number }

/** Who is ahead and who is behind. net above zero means the group owes that person. */
export function balances(db: DB, tripId: number): { people: Balance[]; settle: Settle[]; total: number } {
  const people = peopleOf(db, tripId);
  const paid = new Map(all<{ k: number; v: number }>(db, 'select paid_by k, sum(amount) v from trip_expenses where trip_id=? group by paid_by', tripId).map((r) => [r.k, r.v]));
  const share = new Map(all<{ k: number; v: number }>(db, `select s.person_id k, sum(s.amount) v from trip_shares s join trip_expenses e on e.id=s.expense_id where e.trip_id=? group by s.person_id`, tripId).map((r) => [r.k, r.v]));
  const sent = new Map(all<{ k: number; v: number }>(db, 'select from_person k, sum(amount) v from trip_payments where trip_id=? group by from_person', tripId).map((r) => [r.k, r.v]));
  const got = new Map(all<{ k: number; v: number }>(db, 'select to_person k, sum(amount) v from trip_payments where trip_id=? group by to_person', tripId).map((r) => [r.k, r.v]));
  const rows: Balance[] = people.map((p) => {
    const b = { person_id: p.id, name: p.name, is_me: p.is_me, paid: paid.get(p.id) ?? 0, share: share.get(p.id) ?? 0, sent: sent.get(p.id) ?? 0, received: got.get(p.id) ?? 0, net: 0 };
    b.net = b.paid - b.share + b.sent - b.received;
    return b;
  });
  // Fewest payments that clear everything: match the biggest debtor with the biggest creditor, repeat.
  const owe = rows.filter((r) => r.net < 0).map((r) => ({ id: r.person_id, v: -r.net })).sort((a, b) => b.v - a.v);
  const due = rows.filter((r) => r.net > 0).map((r) => ({ id: r.person_id, v: r.net })).sort((a, b) => b.v - a.v);
  const settle: Settle[] = [];
  let i = 0, j = 0;
  while (i < owe.length && j < due.length) {
    const amt = Math.min(owe[i].v, due[j].v);
    if (amt > 0) settle.push({ from: owe[i].id, to: due[j].id, amount: amt });
    owe[i].v -= amt; due[j].v -= amt;
    if (owe[i].v === 0) i++;
    if (due[j].v === 0) j++;
  }
  return { people: rows, settle, total: get<{ v: number }>(db, 'select coalesce(sum(amount),0) v from trip_expenses where trip_id=?', tripId)?.v ?? 0 };
}

export interface CostLine { date: string; cat: string; v: number }

/**
 * What the trip really cost you. A purchase that was never split counts in full.
 * A split purchase (or one a friend paid for) counts as your share only.
 */
export function tripCosts(db: DB, userId: number, tripId: number): CostLine[] {
  const FROM = `transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id`;
  const plain = all<CostLine>(db, `select t.date, coalesce(t.trip_cat,'Other') cat, -t.amount v from ${FROM}
    where t.user_id=? and t.excluded=0 and ${KIND} != 'transfer' and t.trip_id=? and not exists (select 1 from trip_expenses e where e.tx_id=t.id)`, userId, tripId);
  const mine = all<CostLine>(db, `select e.date, e.trip_cat cat, coalesce(s.amount,0) v from trip_expenses e
    left join trip_shares s on s.expense_id=e.id and s.person_id=(select id from trip_people where trip_id=e.trip_id and is_me=1)
    where e.trip_id=?`, tripId);
  return [...plain, ...mine];
}
