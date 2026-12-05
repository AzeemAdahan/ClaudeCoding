import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { parse, today } from '../util.js';
import type { Ctx } from '../sync.js';

const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'investment', 'loan', 'cash', 'property', 'crypto', 'other'] as const;

/** One call that sets up a fresh Finance Pro: accounts, paycheck, starter budgets and a first goal. */
export function onboardingRouter({ db }: Ctx) {
  const r = Router();

  r.post('/starter', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({
      name: z.string().trim().min(1).max(40).optional(), currency: z.string().length(3).toUpperCase().optional(),
      accounts: z.array(z.object({ name: z.string().trim().min(1).max(80), type: z.enum(ACCOUNT_TYPES), balance: z.number().int(), apr: z.number().min(0).max(100).optional(), min_payment: z.number().int().min(0).optional() })).max(20).default([]),
      income: z.object({ name: z.string().trim().min(1).max(60), amount: z.number().int().positive(), frequency: z.enum(['weekly', 'biweekly', 'monthly']), next_due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable().optional(),
      budgets: z.array(z.object({ category: z.string(), amount: z.number().int().positive() })).max(40).default([]),
      goal: z.object({ name: z.string().trim().min(1).max(60), target: z.number().int().positive(), target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).nullable().optional(),
    }), req.body);
    tx(db, () => {
      if (b.name || b.currency) {
        const u = get<any>(db, 'select name, currency from users where id=?', userId);
        run(db, 'update users set name=?, currency=? where id=?', b.name ?? u.name, b.currency ?? u.currency, userId);
      }
      for (const a of b.accounts) {
        const bal = ['credit', 'loan'].includes(a.type) && a.balance > 0 ? -a.balance : a.balance;
        const id = run(db, `insert into accounts (user_id, name, institution, type, balance, apr, min_payment, is_manual, sort) values (?,?,?,?,?,?,?,1,(select coalesce(max(sort),0)+1 from accounts where user_id=?))`,
          userId, a.name, 'Manual', a.type, bal, a.apr ?? 0, a.min_payment ?? 0, userId).id;
        run(db, 'insert into account_snapshots (account_id, date, balance) values (?,?,?)', id, today(), bal);
      }
      if (b.income) {
        run(db, `insert into recurring (user_id, name, kind, amount, frequency, next_due, match_pattern) values (?,?,?,?,?,?,?)`, userId, b.income.name, 'income', b.income.amount, b.income.frequency, b.income.next_due, b.income.name.toLowerCase());
      }
      const cats = new Map(all<{ id: number; name: string }>(db, 'select id, name from categories where user_id=?', userId).map((c) => [c.name.toLowerCase(), c.id]));
      for (const x of b.budgets) {
        const cid = cats.get(x.category.toLowerCase());
        if (cid) run(db, 'insert into budgets (user_id, category_id, amount) values (?,?,?) on conflict(user_id, category_id) do update set amount=excluded.amount', userId, cid, x.amount);
      }
      if (b.goal) run(db, 'insert into goals (user_id, name, target, target_date, color, icon) values (?,?,?,?,?,?)', userId, b.goal.name, b.goal.target, b.goal.target_date ?? null, '#2f7d4f', 'target');
      run(db, 'update users set onboarded=1 where id=?', userId);
    });
    res.json({ ok: true });
  });

  r.post('/skip', (req, res) => {
    run(db, 'update users set onboarded=1 where id=?', uid(req));
    res.json({ ok: true });
  });

  return r;
}
