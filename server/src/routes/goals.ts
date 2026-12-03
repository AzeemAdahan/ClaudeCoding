import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { diffDays, HttpError, id, parse, today } from '../util.js';
import type { Ctx } from '../sync.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function goalsRouter({ db }: Ctx) {
  const r = Router();

  const decorate = (g: any) => {
    const remaining = Math.max(0, g.target - g.saved);
    let monthly: number | null = null;
    if (g.target_date && remaining > 0) {
      const months = Math.max(1, diffDays(g.target_date, today()) / 30.4);
      monthly = Math.ceil(remaining / months);
    }
    return { ...g, remaining, progress: g.target > 0 ? Math.min(1, g.saved / g.target) : 0, monthly_needed: monthly };
  };

  r.get('/', (req, res) => {
    const rows = all<any>(db, 'select * from goals where user_id=? order by archived, target_date is null, target_date, id', uid(req));
    res.json(rows.map((g) => ({ ...decorate(g), entries: all(db, 'select * from goal_entries where goal_id=? order by date desc, id desc limit 10', g.id) })));
  });

  const body = z.object({
    name: z.string().trim().min(1).max(60), target: z.number().int().positive(), saved: z.number().int().min(0).optional(),
    target_date: date.nullable().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), icon: z.string().max(30).optional(),
  });

  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(body, req.body);
    const row = run(db, 'insert into goals (user_id, name, target, saved, target_date, color, icon) values (?,?,?,?,?,?,?)', userId, b.name, b.target, b.saved ?? 0, b.target_date ?? null, b.color ?? '#257de0', b.icon ?? 'target');
    if (b.saved) run(db, 'insert into goal_entries (goal_id, date, amount, note) values (?,?,?,?)', row.id, today(), b.saved, 'Starting balance');
    res.status(201).json(decorate(get(db, 'select * from goals where id=?', row.id)));
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), gid = id(req.params.id);
    const g = get<any>(db, 'select * from goals where id=? and user_id=?', gid, userId);
    if (!g) throw new HttpError(404, 'Goal not found');
    const b = parse(body.partial().extend({ archived: z.boolean().optional() }), req.body);
    run(db, 'update goals set name=?, target=?, target_date=?, color=?, icon=?, archived=? where id=?',
      b.name ?? g.name, b.target ?? g.target, b.target_date === undefined ? g.target_date : b.target_date, b.color ?? g.color, b.icon ?? g.icon, b.archived === undefined ? g.archived : b.archived, gid);
    res.json(decorate(get(db, 'select * from goals where id=?', gid)));
  });

  r.post('/:id/entries', (req, res) => {
    const userId = uid(req), gid = id(req.params.id);
    const g = get<any>(db, 'select * from goals where id=? and user_id=?', gid, userId);
    if (!g) throw new HttpError(404, 'Goal not found');
    const b = parse(z.object({ amount: z.number().int().refine((n) => n !== 0), note: z.string().max(100).optional(), date: date.optional() }), req.body);
    tx(db, () => {
      run(db, 'insert into goal_entries (goal_id, date, amount, note) values (?,?,?,?)', gid, b.date ?? today(), b.amount, b.note ?? '');
      run(db, 'update goals set saved = max(0, saved + ?) where id=?', b.amount, gid);
    });
    res.json(decorate(get(db, 'select * from goals where id=?', gid)));
  });

  r.delete('/:id', (req, res) => {
    run(db, 'delete from goals where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });

  return r;
}
