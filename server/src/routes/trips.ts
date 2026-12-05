import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { addDays, diffDays, HttpError, id, parse, today } from '../util.js';
import { KIND } from '../sql.js';
import { guessTripCat, TRIP_CATS } from '../trips.js';
import type { Ctx } from '../sync.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tripBody = z.object({
  name: z.string().trim().min(1).max(60), destination: z.string().trim().max(60).optional(), start_date: date, end_date: date,
  budget: z.number().int().min(0).optional(), travelers: z.number().int().min(1).max(30).optional(),
  icon: z.string().max(30).optional(), color: z.string().max(20).optional(), notes: z.string().max(1000).optional(),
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
  const spentOf = (userId: number, tid: number) => -(get<{ v: number }>(db, `select coalesce(sum(t.amount),0) v from ${FROM} where ${SPEND} and t.trip_id=?`, userId, tid)?.v ?? 0);
  const status = (t: any, now: string) => (t.end_date < now ? 'past' : t.start_date > now ? 'upcoming' : 'active');

  r.get('/', (req, res) => {
    const userId = uid(req), now = today();
    const rows = all<any>(db, 'select * from trips where user_id=? order by start_date desc', userId).map((t) => {
      const spent = spentOf(userId, t.id);
      return { ...t, spent, status: status(t, now), days: diffDays(t.end_date, t.start_date) + 1, count: get<{ n: number }>(db, 'select count(*) n from transactions where trip_id=? and user_id=?', t.id, userId)?.n ?? 0 };
    });
    res.json({ trips: rows, categories: TRIP_CATS });
  });

  r.get('/:id', (req, res) => {
    const userId = uid(req), now = today();
    const t = owned(userId, id(req.params.id));
    const lines = all<{ category: string; planned: number }>(db, 'select category, planned from trip_lines where trip_id=?', t.id);
    const by = new Map(all<{ cat: string; v: number }>(db, `select coalesce(t.trip_cat,'Other') cat, -sum(t.amount) v from ${FROM} where ${SPEND} and t.trip_id=? group by 1`, userId, t.id).map((x) => [x.cat, x.v]));
    const names = [...TRIP_CATS.filter((c) => lines.some((l) => l.category === c) || by.has(c)), ...[...by.keys()].filter((k) => !TRIP_CATS.includes(k as any))];
    const rows = names.map((category) => ({ category, planned: lines.find((l) => l.category === category)?.planned ?? 0, spent: by.get(category) ?? 0 }));
    const spent = rows.reduce((s, x) => s + x.spent, 0);
    const days = diffDays(t.end_date, t.start_date) + 1;
    const daysDone = Math.max(0, Math.min(days, diffDays(now, t.start_date) + 1));
    const series = all<{ date: string; v: number }>(db, `select t.date, -sum(t.amount) v from ${FROM} where ${SPEND} and t.trip_id=? group by t.date order by t.date`, userId, t.id);
    const txs = all(db, `select t.id, t.date, t.amount, t.merchant, t.trip_cat, c.name category_name, a.name account_name from ${FROM} where t.user_id=? and t.trip_id=? order by t.date desc, t.id desc`, userId, t.id);
    const budget = t.budget;
    res.json({
      trip: { ...t, status: status(t, now), days }, lines: rows, spent, budget, remaining: budget - spent,
      per_person: Math.round(spent / t.travelers), per_day_budget: Math.round(budget / days), per_day_actual: daysDone ? Math.round(spent / daysDone) : 0,
      days_done: daysDone, series, transactions: txs,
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
    const n = run(db, `update transactions set trip_id=null, trip_cat=null where user_id=? and id in (${b.ids.map(() => '?').join(',')})`, userId, ...b.ids).changes;
    res.json({ detached: n });
  });

  void addDays;
  return r;
}
