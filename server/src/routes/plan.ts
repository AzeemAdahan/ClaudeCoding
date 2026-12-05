import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { addDays, diffDays, HttpError, id, monthStart, parse, today } from '../util.js';
import { upcoming } from '../recurring.js';
import { isDone, isScheduled, loadChecks, loadItems, occursOn, periodKey, priorities, safeToSpend, streak, weekStart, type PlanItem } from '../plan.js';
import type { Ctx } from '../sync.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TIMES = ['morning', 'afternoon', 'evening', 'anytime'] as const;

const itemBody = z.object({
  title: z.string().trim().min(1).max(80), note: z.string().trim().max(80).optional(), icon: z.string().max(30).optional(),
  period: z.enum(['daily', 'weekly', 'monthly', 'once']), day: z.number().int().min(0).max(31).nullable().optional(),
  due_date: date.nullable().optional(), time_of_day: z.enum(TIMES).optional(),
  goal_id: z.number().int().nullable().optional(), amount: z.number().int().positive().nullable().optional(),
});

export function planRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const userId = uid(req), now = today();
    const d = date.safeParse(req.query.date).success ? String(req.query.date) : now;
    const ws = weekStart(d), we = addDays(ws, 6);
    const items = loadItems(db, userId);
    const checks = loadChecks(db, userId, addDays(ws, -35), we);

    const horizon = Math.min(120, Math.max(1, diffDays(we, now)));
    const up = we >= now ? upcoming(db, userId, horizon) : [];
    const paid = all<any>(db, `select id recurring_id, name, kind, amount, last_paid date from recurring where user_id=? and status='active' and last_paid between ? and ?`, userId, ws, we);
    const billsOn = (dt: string) => [
      ...up.filter((u) => u.date === dt || (dt === now && u.date < now)).map((u) => ({ ...u, done: false })),
      ...paid.filter((p) => p.date === dt).map((p) => ({ ...p, done: true, overdue: false })),
    ];

    const days = Array.from({ length: 7 }, (_, i) => {
      const dt = addDays(ws, i);
      const list = items.filter((it) => occursOn(it, dt));
      return { date: dt, total: list.length, done: list.filter((it) => isDone(checks, it, dt)).length, bills: billsOn(dt).filter((b) => !b.done).length };
    });

    const custom = [
      ...items.filter((it) => occursOn(it, d)),
      ...(d === now ? items.filter((it) => it.period === 'once' && it.due_date && it.due_date < now && !isDone(checks, it, it.due_date)) : []),
    ];
    const rows = custom.map((it: PlanItem) => ({
      key: `p:${it.id}`, source: 'plan' as const, id: it.id, title: it.title, note: it.note, icon: it.icon, period: it.period, day: it.day,
      time_of_day: it.time_of_day, goal_id: it.goal_id, amount: it.amount, scheduled: isScheduled(it),
      overdue: it.period === 'once' && Boolean(it.due_date && it.due_date < d), done: isDone(checks, it, d),
    }));
    const bills = billsOn(d).map((b) => ({ key: `b:${b.recurring_id}`, source: 'bill' as const, id: b.recurring_id, title: b.name, kind: b.kind, amount: b.amount, overdue: Boolean(b.overdue), done: b.done, icon: b.kind === 'income' ? 'banknote' : 'receipt', time_of_day: 'bills' as const }));

    const groups: { key: string; items: any[] }[] = [];
    if (bills.length) groups.push({ key: 'bills', items: bills });
    for (const t of TIMES) {
      const list = rows.filter((x) => x.time_of_day === t);
      if (list.length) groups.push({ key: t, items: list });
    }
    const all_ = [...bills, ...rows];
    res.json({
      date: d, today: now, week_start: ws, days, groups,
      stats: { done: all_.filter((x) => x.done).length, total: all_.length },
      review: get<{ n: number }>(db, 'select count(*) n from transactions where user_id=? and needs_review=1', userId)?.n ?? 0,
      streak: streak(db, userId, now), priorities: priorities(db, userId, now), safe: safeToSpend(db, userId, now),
    });
  });

  r.get('/items', (req, res) => res.json(all(db, 'select * from plan_items where user_id=? and archived=0 order by sort, id', uid(req))));

  r.post('/items', (req, res) => {
    const userId = uid(req);
    const b = parse(itemBody, req.body);
    if (b.period === 'once' && !b.due_date) throw new HttpError(400, 'Pick a date for a one-time task');
    if (b.goal_id && !get(db, 'select 1 x from goals where id=? and user_id=?', b.goal_id, userId)) throw new HttpError(400, 'Unknown goal');
    const row = run(db, `insert into plan_items (user_id, title, note, icon, period, day, due_date, time_of_day, goal_id, amount, sort)
      values (?,?,?,?,?,?,?,?,?,?,(select coalesce(max(sort),0)+1 from plan_items where user_id=?))`,
      userId, b.title, b.note ?? '', b.icon ?? (b.goal_id ? 'piggy-bank' : 'check'), b.period, b.period === 'daily' || b.period === 'once' ? null : b.day ?? null,
      b.period === 'once' ? b.due_date : null, b.time_of_day ?? 'anytime', b.goal_id ?? null, b.amount ?? null, userId);
    res.status(201).json(get(db, 'select * from plan_items where id=?', row.id));
  });

  r.patch('/items/:id', (req, res) => {
    const userId = uid(req), pid = id(req.params.id);
    const it = get<PlanItem>(db, 'select * from plan_items where id=? and user_id=?', pid, userId);
    if (!it) throw new HttpError(404, 'Not found');
    const b = parse(itemBody.partial(), req.body);
    const period = b.period ?? it.period;
    run(db, `update plan_items set title=?, note=?, icon=?, period=?, day=?, due_date=?, time_of_day=?, goal_id=?, amount=? where id=?`,
      b.title ?? it.title, b.note ?? it.note, b.icon ?? it.icon, period,
      period === 'daily' || period === 'once' ? null : b.day === undefined ? it.day : b.day,
      period === 'once' ? (b.due_date === undefined ? it.due_date : b.due_date) : null,
      b.time_of_day ?? it.time_of_day, b.goal_id === undefined ? it.goal_id : b.goal_id, b.amount === undefined ? it.amount : b.amount, pid);
    res.json(get(db, 'select * from plan_items where id=?', pid));
  });

  r.delete('/items/:id', (req, res) => {
    run(db, 'delete from plan_items where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });

  /** Tick or untick an item. Goal-linked items also add (or take back) a contribution. */
  r.post('/check', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ item_id: z.number().int(), date, done: z.boolean() }), req.body);
    const it = get<PlanItem>(db, 'select * from plan_items where id=? and user_id=?', b.item_id, userId);
    if (!it) throw new HttpError(404, 'Not found');
    const key = it.period === 'once' && it.due_date ? it.due_date : periodKey(it, b.date);
    tx(db, () => {
      const existing = get<{ ref: number | null }>(db, 'select ref from plan_checks where item_id=? and period_key=?', it.id, key);
      if (b.done && !existing) {
        let ref: number | null = null;
        if (it.goal_id && it.amount) {
          ref = run(db, 'insert into goal_entries (goal_id, date, amount, note) values (?,?,?,?)', it.goal_id, b.date, it.amount, 'From your plan').id;
          run(db, 'update goals set saved = saved + ? where id=?', it.amount, it.goal_id);
        }
        run(db, 'insert into plan_checks (item_id, period_key, ref) values (?,?,?)', it.id, key, ref);
      } else if (!b.done && existing) {
        if (existing.ref) {
          const e = get<{ amount: number; goal_id: number }>(db, 'select amount, goal_id from goal_entries where id=?', existing.ref);
          if (e) { run(db, 'update goals set saved = max(0, saved - ?) where id=?', e.amount, e.goal_id); run(db, 'delete from goal_entries where id=?', existing.ref); }
        }
        run(db, 'delete from plan_checks where item_id=? and period_key=?', it.id, key);
      }
    });
    res.json({ ok: true, streak: streak(db, userId) });
  });

  void monthStart;
  return r;
}
