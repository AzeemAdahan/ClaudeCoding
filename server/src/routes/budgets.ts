import { Router } from 'express';
import { z } from 'zod';
import { get, run } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse, today } from '../util.js';
import { budgetSummary, suggestBudgets } from '../budget.js';
import type { Ctx } from '../sync.js';

export function budgetsRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : today().slice(0, 7);
    res.json(budgetSummary(db, uid(req), month));
  });

  r.get('/suggest', (req, res) => res.json(suggestBudgets(db, uid(req))));

  r.put('/', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ category_id: z.number().int(), amount: z.number().int().positive(), rollover: z.boolean().optional() }), req.body);
    if (!get(db, 'select 1 x from categories where id=? and user_id=?', b.category_id, userId)) throw new HttpError(400, 'Unknown category');
    run(db, `insert into budgets (user_id, category_id, amount, rollover) values (?,?,?,?)
             on conflict(user_id, category_id) do update set amount=excluded.amount, rollover=coalesce(?, rollover)`,
      userId, b.category_id, b.amount, b.rollover ? 1 : 0, b.rollover === undefined ? null : b.rollover ? 1 : 0);
    res.json({ ok: true });
  });

  r.delete('/:id', (req, res) => {
    run(db, 'delete from budgets where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });

  return r;
}
