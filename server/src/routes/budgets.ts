import { Router } from 'express';
import { z } from 'zod';
import { all, get, run } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, monthEnd, monthStart, parse, today } from '../util.js';
import { TX_FROM, TX_OK } from '../sql.js';
import type { Ctx } from '../sync.js';

export function budgetsRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const userId = uid(req);
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : today().slice(0, 7);
    const from = monthStart(month + '-01'), to = monthEnd(month + '-01');
    const spent = all<{ category_id: number | null; spent: number }>(db,
      `select t.category_id, -sum(t.amount) spent from ${TX_FROM}
       where ${TX_OK} and t.date between ? and ? and coalesce(c.kind,'expense')='expense' group by t.category_id`, userId, from, to);
    const spentBy = new Map(spent.map((s) => [s.category_id, s.spent]));
    const items = all<any>(db, `select b.id, b.category_id, b.amount, c.name, c.color, c.icon from budgets b join categories c on c.id=b.category_id where b.user_id=? order by b.amount desc`, userId)
      .map((b) => ({ ...b, spent: Math.max(0, spentBy.get(b.category_id) ?? 0) }));
    const budgeted = new Set(items.map((i) => i.category_id));
    const unbudgeted = all<any>(db, `select id category_id, name, color, icon from categories where user_id=? and kind='expense'`, userId)
      .map((c) => ({ ...c, spent: Math.max(0, spentBy.get(c.category_id) ?? 0) }))
      .filter((c) => !budgeted.has(c.category_id) && c.spent > 0)
      .sort((a, b) => b.spent - a.spent);
    const income = get<{ v: number }>(db, `select coalesce(sum(t.amount),0) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and coalesce(c.kind, case when t.amount<0 then 'expense' else 'income' end)='income'`, userId, from, to)?.v ?? 0;
    res.json({
      month, items, unbudgeted, income,
      totals: { budgeted: items.reduce((s, i) => s + i.amount, 0), spent: items.reduce((s, i) => s + i.spent, 0), unbudgetedSpent: unbudgeted.reduce((s, i) => s + i.spent, 0) },
    });
  });

  r.put('/', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ category_id: z.number().int(), amount: z.number().int().positive() }), req.body);
    if (!get(db, 'select 1 x from categories where id=? and user_id=?', b.category_id, userId)) throw new HttpError(400, 'Unknown category');
    run(db, 'insert into budgets (user_id, category_id, amount) values (?,?,?) on conflict(user_id, category_id) do update set amount=excluded.amount', userId, b.category_id, b.amount);
    res.json({ ok: true });
  });

  r.delete('/:id', (req, res) => {
    run(db, 'delete from budgets where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });

  return r;
}
