import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { addDays, diffDays, HttpError, id, parse, today } from '../util.js';
import { KIND } from '../sql.js';
import { guessTripCat, TRIP_CATS } from '../trips.js';
import { balances, ensureMe, forgetExpenseFor, peopleOf, saveExpense, syncTravelers, tripCosts } from '../split.js';
import type { Ctx } from '../sync.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tripBody = z.object({
  name: z.string().trim().min(1).max(60), destination: z.string().trim().max(60).optional(), start_date: date, end_date: date,
  budget: z.number().int().min(0).optional(), travelers: z.number().int().min(1).max(30).optional(),
  icon: z.string().max(30).optional(), color: z.string().max(20).optional(), notes: z.string().max(1000).optional(),
});
const splitSchema = z.object({
  mode: z.enum(['equal', 'exact', 'percent']),
  people: z.array(z.object({ person_id: z.number().int(), value: z.number().optional() })).min(1).max(30),
});
const FROM = `transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id`;
const SPEND = `t.user_id = ? and t.excluded = 0 and ${KIND} != 'transfer'`;

export function tripsRouter({ db }: Ctx) {
  const r = Router();

  const owned = (userId: number, tid: number) => {
    const t = get<any>(db, 'select * from trips where id=? and user_id=?', tid, userId);
    if (!t) throw new HttpError(404, 'Trip not found');
    return t;
  };
  /** What the trip cost you: whole purchases you did not split, plus your share of the ones you did. */
  const spentOf = (userId: number, tid: number) => tripCosts(db, userId, tid).reduce((s, l) => s + l.v, 0);
  const status = (t: any, now: string) => (t.end_date < now ? 'past' : t.start_date > now ? 'upcoming' : 'active');

  r.get('/', (req, res) => {
    const userId = uid(req), now = today();
    const rows = all<any>(db, 'select * from trips where user_id=? order by start_date desc', userId).map((t) => {
      const spent = spentOf(userId, t.id);
      return { ...t, spent, status: status(t, now), days: diffDays(t.end_date, t.start_date) + 1, count: (get<{ n: number }>(db, 'select count(*) n from transactions where trip_id=? and user_id=?', t.id, userId)?.n ?? 0) + (get<{ n: number }>(db, 'select count(*) n from trip_expenses where trip_id=? and tx_id is null', t.id)?.n ?? 0), shared: (get<{ n: number }>(db, 'select count(*) n from trip_people where trip_id=?', t.id)?.n ?? 0) > 1 };
    });
    res.json({ trips: rows, categories: TRIP_CATS });
  });

  r.get('/:id', (req, res) => {
    const userId = uid(req), now = today();
    const t = owned(userId, id(req.params.id));
    const lines = all<{ category: string; planned: number }>(db, 'select category, planned from trip_lines where trip_id=?', t.id);
    const costs = tripCosts(db, userId, t.id);
    const by = new Map<string, number>();
    const perDay = new Map<string, number>();
    for (const c of costs) { by.set(c.cat, (by.get(c.cat) ?? 0) + c.v); perDay.set(c.date, (perDay.get(c.date) ?? 0) + c.v); }
    const names = [...TRIP_CATS.filter((c) => lines.some((l) => l.category === c) || by.has(c)), ...[...by.keys()].filter((k) => !TRIP_CATS.includes(k as any))];
    const rows = names.map((category) => ({ category, planned: lines.find((l) => l.category === category)?.planned ?? 0, spent: by.get(category) ?? 0 }));
    const spent = costs.reduce((s, c) => s + c.v, 0);
    const days = diffDays(t.end_date, t.start_date) + 1;
    const daysDone = Math.max(0, Math.min(days, diffDays(now, t.start_date) + 1));
    const series = [...perDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, v]) => ({ date, v }));
    const txs = all(db, `select t.id, t.date, t.amount, t.merchant, t.trip_cat, c.name category_name, a.name account_name,
        (select count(*) from trip_expenses e where e.tx_id=t.id) split, (select count(*) from receipts rc where rc.tx_id=t.id) receipts
      from ${FROM} where t.user_id=? and t.trip_id=? order by t.date desc, t.id desc`, userId, t.id);
    const bal = balances(db, t.id);
    const name = new Map(bal.people.map((p) => [p.person_id, p.name]));
    const expenses = all<any>(db, `select e.id, e.tx_id, e.date, e.merchant, e.amount, e.paid_by, e.trip_cat, e.mode, e.note from trip_expenses e where e.trip_id=? order by e.date desc, e.id desc`, t.id).map((e) => ({
      ...e, paid_by_name: name.get(e.paid_by) ?? '?',
      shares: all<{ person_id: number; amount: number }>(db, 'select person_id, amount from trip_shares where expense_id=? order by amount desc', e.id).map((x) => ({ ...x, name: name.get(x.person_id) ?? '?' })),
    }));
    const payments = all<any>(db, 'select id, from_person, to_person, amount, date, note from trip_payments where trip_id=? order by date desc, id desc', t.id)
      .map((p) => ({ ...p, from_name: name.get(p.from_person) ?? '?', to_name: name.get(p.to_person) ?? '?' }));
    const groupSpent = costs.length || expenses.length ? (txs as any[]).filter((x) => !x.split).reduce((s, x) => s - x.amount, 0) + expenses.reduce((s, e) => s + e.amount, 0) : 0;
    const budget = t.budget;
    res.json({
      trip: { ...t, status: status(t, now), days }, lines: rows, spent, budget, remaining: budget - spent,
      per_person: bal.people.length > 1 ? Math.round(groupSpent / bal.people.length) : Math.round(spent / t.travelers), group_spent: groupSpent,
      per_day_budget: Math.round(budget / days), per_day_actual: daysDone ? Math.round(spent / daysDone) : 0,
      days_done: daysDone, series, transactions: txs,
      people: bal.people, settle: bal.settle.map((x) => ({ ...x, from_name: name.get(x.from) ?? '?', to_name: name.get(x.to) ?? '?' })), expenses, payments,
    });
  });

  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(tripBody, req.body);
    if (b.end_date < b.start_date) throw new HttpError(400, 'The trip cannot end before it starts');
    const row = run(db, 'insert into trips (user_id, name, destination, start_date, end_date, budget, travelers, icon, color, notes) values (?,?,?,?,?,?,?,?,?,?)',
      userId, b.name, b.destination ?? '', b.start_date, b.end_date, b.budget ?? 0, b.travelers ?? 1, b.icon ?? 'plane', b.color ?? '#2a6fdb', b.notes ?? '');
    res.status(201).json(get(db, 'select * from trips where id=?', row.id));
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(tripBody.partial(), req.body);
    const start = b.start_date ?? t.start_date, end = b.end_date ?? t.end_date;
    if (end < start) throw new HttpError(400, 'The trip cannot end before it starts');
    run(db, 'update trips set name=?, destination=?, start_date=?, end_date=?, budget=?, travelers=?, icon=?, color=?, notes=? where id=?',
      b.name ?? t.name, b.destination ?? t.destination, start, end, b.budget ?? t.budget, b.travelers ?? t.travelers, b.icon ?? t.icon, b.color ?? t.color, b.notes ?? t.notes, t.id);
    res.json(get(db, 'select * from trips where id=?', t.id));
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    tx(db, () => {
      run(db, 'update transactions set trip_id=null, trip_cat=null where trip_id=? and user_id=?', t.id, userId);
      for (const tbl of ['trip_payments', 'trip_expenses', 'trip_people', 'trip_lines']) run(db, `delete from ${tbl} where trip_id=?`, t.id);
      run(db, 'delete from trips where id=?', t.id);
    });
    res.json({ ok: true });
  });

  /** Planned amounts per part of the trip. The trip budget becomes their total. */
  r.put('/:id/lines', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(z.object({ lines: z.array(z.object({ category: z.string().trim().min(1).max(30), planned: z.number().int().min(0) })).max(20) }), req.body);
    tx(db, () => {
      run(db, 'delete from trip_lines where trip_id=?', t.id);
      for (const l of b.lines) if (l.planned > 0) run(db, 'insert into trip_lines (trip_id, category, planned) values (?,?,?)', t.id, l.category, l.planned);
      const sum = b.lines.reduce((s, l) => s + l.planned, 0);
      if (sum > 0) run(db, 'update trips set budget=? where id=?', sum, t.id);
    });
    res.json({ ok: true });
  });

  /** File existing transactions under a trip, either the ones you pick or all unfiled spending in the trip dates. */
  r.post('/:id/attach', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(z.object({ ids: z.array(z.number().int()).max(500).optional(), from_dates: z.boolean().optional(), trip_cat: z.string().max(30).optional() }), req.body);
    let rows: { id: number; cat: string | null }[] = [];
    if (b.ids?.length) {
      rows = all(db, `select t.id, c.name cat from ${FROM} where t.user_id=? and t.id in (${b.ids.map(() => '?').join(',')})`, userId, ...b.ids);
    } else if (b.from_dates) {
      rows = all(db, `select t.id, c.name cat from ${FROM} where ${SPEND} and t.amount < 0 and t.trip_id is null and t.date between ? and ?`, userId, t.start_date, t.end_date);
    }
    tx(db, () => { for (const x of rows) run(db, 'update transactions set trip_id=?, trip_cat=? where id=?', t.id, b.trip_cat ?? guessTripCat(x.cat), x.id); });
    res.json({ attached: rows.length });
  });

  r.post('/detach', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ ids: z.array(z.number().int()).min(1).max(500) }), req.body);
    forgetExpenseFor(db, b.ids);
    const n = run(db, `update transactions set trip_id=null, trip_cat=null where user_id=? and id in (${b.ids.map(() => '?').join(',')})`, userId, ...b.ids).changes;
    res.json({ detached: n });
  });

  // ---------- splitting a trip between travelers ----------
  const person = (tid: number, pid: number) => {
    const p = get<any>(db, 'select * from trip_people where id=? and trip_id=?', pid, tid);
    if (!p) throw new HttpError(404, 'That person is not on this trip');
    return p;
  };

  r.post('/:id/people', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(z.object({ name: z.string().trim().min(1).max(40) }), req.body);
    tx(db, () => {
      ensureMe(db, t.id, userId);
      if (get<{ n: number }>(db, 'select count(*) n from trip_people where trip_id=?', t.id)!.n >= 30) throw new HttpError(400, 'That is plenty of people for one trip');
      if (get(db, 'select 1 x from trip_people where trip_id=? and lower(name)=lower(?)', t.id, b.name)) throw new HttpError(409, 'Someone with that name is already on the trip');
      run(db, 'insert into trip_people (trip_id, name, is_me, sort) values (?,?,0,(select coalesce(max(sort),0)+1 from trip_people where trip_id=?))', t.id, b.name, t.id);
      syncTravelers(db, t.id);
    });
    res.status(201).json({ people: peopleOf(db, t.id) });
  });

  r.patch('/:id/people/:pid', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id)), p = person(t.id, id(req.params.pid));
    const b = parse(z.object({ name: z.string().trim().min(1).max(40) }), req.body);
    if (get(db, 'select 1 x from trip_people where trip_id=? and lower(name)=lower(?) and id != ?', t.id, b.name, p.id)) throw new HttpError(409, 'Someone with that name is already on the trip');
    run(db, 'update trip_people set name=? where id=?', b.name, p.id);
    res.json({ people: peopleOf(db, t.id) });
  });

  r.delete('/:id/people/:pid', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id)), p = person(t.id, id(req.params.pid));
    if (p.is_me) throw new HttpError(400, 'You cannot remove yourself from your own trip');
    const used = get<{ n: number }>(db, `select (select count(*) from trip_expenses where paid_by=?) + (select count(*) from trip_shares where person_id=?) + (select count(*) from trip_payments where from_person=? or to_person=?) n`, p.id, p.id, p.id, p.id)!.n;
    if (used) throw new HttpError(409, `${p.name} is part of some expenses. Remove or change those first.`);
    tx(db, () => { run(db, 'delete from trip_people where id=?', p.id); syncTravelers(db, t.id); });
    res.json({ people: peopleOf(db, t.id) });
  });

  const expenseBody = z.object({
    merchant: z.string().trim().min(1).max(80), date, amount: z.number().int().positive(), paid_by: z.number().int(),
    trip_cat: z.string().max(30).optional(), note: z.string().max(300).optional(), split: splitSchema,
  });

  /** Something a friend paid for, or a shared cost that never touched your accounts. */
  r.post('/:id/expenses', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(expenseBody, req.body);
    const eid = tx(db, () => {
      person(t.id, b.paid_by);
      return saveExpense(db, { tripId: t.id, date: b.date, merchant: b.merchant, amount: b.amount, paidBy: b.paid_by, tripCat: b.trip_cat ?? 'Other', note: b.note, split: b.split });
    });
    res.status(201).json({ id: eid });
  });

  r.patch('/:id/expenses/:eid', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const e = get<any>(db, 'select * from trip_expenses where id=? and trip_id=?', id(req.params.eid), t.id);
    if (!e) throw new HttpError(404, 'Expense not found');
    const b = parse(expenseBody.partial({ merchant: true, date: true, amount: true, paid_by: true }), req.body);
    tx(db, () => {
      // A split tied to one of your purchases keeps that purchase's amount and payer.
      const linked = e.tx_id != null;
      const paidBy = linked ? e.paid_by : b.paid_by ?? e.paid_by;
      person(t.id, paidBy);
      saveExpense(db, { tripId: t.id, txId: e.tx_id, date: linked ? e.date : b.date ?? e.date, merchant: linked ? e.merchant : b.merchant ?? e.merchant, amount: linked ? e.amount : b.amount ?? e.amount, paidBy, tripCat: b.trip_cat ?? e.trip_cat, note: b.note ?? e.note, split: b.split }, e.id);
    });
    res.json({ ok: true });
  });

  r.delete('/:id/expenses/:eid', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    run(db, 'delete from trip_expenses where id=? and trip_id=?', id(req.params.eid), t.id);
    res.json({ ok: true });
  });

  /** Split one of your own purchases on this trip. You paid, so you are owed the other shares back. */
  r.post('/:id/split-tx', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(z.object({ tx_id: z.number().int(), split: splitSchema, trip_cat: z.string().max(30).optional(), note: z.string().max(300).optional() }), req.body);
    const x = get<any>(db, 'select * from transactions where id=? and user_id=? and trip_id=?', b.tx_id, userId, t.id);
    if (!x) throw new HttpError(404, 'Add that purchase to the trip first');
    if (x.amount >= 0) throw new HttpError(400, 'Only spending can be split');
    tx(db, () => {
      const me = ensureMe(db, t.id, userId);
      saveExpense(db, { tripId: t.id, txId: x.id, date: x.date, merchant: x.merchant, amount: -x.amount, paidBy: me, tripCat: b.trip_cat ?? x.trip_cat ?? 'Other', note: b.note, split: b.split });
    });
    res.json({ ok: true });
  });

  r.delete('/:id/split-tx/:txid', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const x = get<any>(db, 'select id from transactions where id=? and user_id=? and trip_id=?', id(req.params.txid), userId, t.id);
    if (x) forgetExpenseFor(db, [x.id]);
    res.json({ ok: true });
  });

  /** Split every unsplit purchase on the trip equally. The quick way to start. */
  r.post('/:id/split-all', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(z.object({ person_ids: z.array(z.number().int()).max(30).optional() }), req.body ?? {});
    let n = 0;
    tx(db, () => {
      const me = ensureMe(db, t.id, userId);
      const ids = b.person_ids?.length ? b.person_ids : peopleOf(db, t.id).map((p) => p.id);
      if (ids.length < 2) throw new HttpError(400, 'Add the people you travelled with first');
      const rows = all<any>(db, `select t.* from transactions t where t.user_id=? and t.trip_id=? and t.amount < 0 and not exists (select 1 from trip_expenses e where e.tx_id=t.id)`, userId, t.id);
      for (const x of rows) {
        saveExpense(db, { tripId: t.id, txId: x.id, date: x.date, merchant: x.merchant, amount: -x.amount, paidBy: me, tripCat: x.trip_cat ?? 'Other', split: { mode: 'equal', people: ids.map((person_id) => ({ person_id })) } });
        n++;
      }
    });
    res.json({ split: n });
  });

  /** Money handed over between travelers to even things out. */
  r.post('/:id/payments', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    const b = parse(z.object({ from_person: z.number().int(), to_person: z.number().int(), amount: z.number().int().positive(), date, note: z.string().max(200).optional() }), req.body);
    if (b.from_person === b.to_person) throw new HttpError(400, 'Pick two different people');
    person(t.id, b.from_person); person(t.id, b.to_person);
    const row = run(db, 'insert into trip_payments (trip_id, from_person, to_person, amount, date, note) values (?,?,?,?,?,?)', t.id, b.from_person, b.to_person, b.amount, b.date, b.note ?? '');
    res.status(201).json({ id: row.id });
  });

  r.delete('/:id/payments/:pid', (req, res) => {
    const userId = uid(req), t = owned(userId, id(req.params.id));
    run(db, 'delete from trip_payments where id=? and trip_id=?', id(req.params.pid), t.id);
    res.json({ ok: true });
  });

  void addDays;
  return r;
}
