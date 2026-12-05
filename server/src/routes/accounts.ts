import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse, today } from '../util.js';
import { KIND, TX_FROM, TX_OK } from '../sql.js';
import { accountDetail, cardsOverview } from '../cards.js';
import type { Ctx } from '../sync.js';

const cardBits = {
  credit_limit: z.number().int().min(0).optional(),
  statement_day: z.number().int().min(1).max(31).nullable().optional(),
  due_day: z.number().int().min(1).max(31).nullable().optional(),
  rewards_rate: z.number().min(0).max(100).optional(),
};
const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'investment', 'loan', 'cash', 'property', 'crypto', 'other'] as const;

export function accountsRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const rows = all<any>(db, `
      select a.*, i.institution_name item_institution, i.status item_status, i.last_synced_at item_synced, i.error item_error
      from accounts a left join plaid_items i on i.id = a.item_id
      where a.user_id=? order by a.sort, a.id`, uid(req));
    let assets = 0, liabilities = 0;
    for (const a of rows) {
      if (a.is_hidden || !a.in_networth) continue;
      if (a.balance >= 0) assets += a.balance; else liabilities += a.balance;
    }
    res.json({ accounts: rows, totals: { assets, liabilities, net: assets + liabilities } });
  });

  /**
   * Everything the Savings screen shows: each savings account with this month's movement, the total,
   * a year of balances, and what you earn and spend (for the savings rate and months of cover).
   * Past balances are rebuilt by taking later transactions back off today's balance, so they work
   * for imported accounts that only have one saved balance.
   */
  r.get('/savings/overview', (req, res) => {
    const userId = uid(req);
    const now = today(), month = now.slice(0, 7), from = `${month}-01`;
    const accts = all<any>(db, `select id, name, institution, mask, balance, savings_target, item_id from accounts where user_id=? and type='savings' and is_hidden=0 order by balance desc, id`, userId);
    const ids = accts.map((a) => a.id);
    const ph = ids.map(() => '?').join(',');
    const moved = new Map<number, number>();
    const after = (d: string) => (ids.length ? get<{ s: number }>(db, `select coalesce(sum(amount),0) s from transactions where account_id in (${ph}) and date > ?`, ...ids, d)!.s : 0);
    if (ids.length) for (const r of all<{ account_id: number; s: number }>(db, `select account_id, sum(amount) s from transactions where account_id in (${ph}) and date >= ? and date <= ? group by account_id`, ...ids, from, now)) moved.set(r.account_id, r.s);
    const total = accts.reduce((n, a) => n + a.balance, 0);
    const series: { date: string; balance: number }[] = [];
    if (ids.length) {
      const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5))];
      for (let i = 11; i >= 0; i--) {
        const d = new Date(Date.UTC(y, m - 1 - i + 1, 0)); // last day of that month
        const end = i === 0 ? now : d.toISOString().slice(0, 10);
        series.push({ date: end, balance: total - after(end) });
      }
    }
    const three = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 - 3, 1)).toISOString().slice(0, 10);
    const sum = (where: string, ...p: (string | number)[]) => get<{ s: number }>(db, `select coalesce(sum(t.amount),0) s from ${TX_FROM} where ${TX_OK} and ${where}`, userId, ...p)!.s;
    const spent3 = -sum(`${KIND} = 'expense' and t.amount < 0 and t.date >= ? and t.date < ?`, three, from);
    const spending = -sum(`${KIND} = 'expense' and t.amount < 0 and t.date >= ? and t.date <= ?`, from, now);
    const income = sum(`${KIND} = 'income' and t.amount > 0 and t.date >= ? and t.date <= ?`, from, now);
    res.json({
      accounts: accts.map((a) => ({ id: a.id, name: a.name, institution: a.institution, mask: a.mask, balance: a.balance, target: a.savings_target, linked: a.item_id != null, month_change: moved.get(a.id) ?? 0 })),
      total, month_change: [...moved.values()].reduce((n, v) => n + v, 0), series,
      income, spending, avg_monthly_spend: spent3 > 0 ? Math.round(spent3 / 3) : spending,
    });
  });

  r.get('/cards/overview', (req, res) => res.json(cardsOverview(db, uid(req))));
  r.get('/:id/detail', (req, res) => res.json(accountDetail(db, uid(req), id(req.params.id), String(req.query.period ?? 'cycle'))));

  r.post('/', (req, res) => {
    const b = parse(z.object({
      name: z.string().trim().min(1).max(80),
      type: z.enum(ACCOUNT_TYPES),
      balance: z.number().int(),
      institution: z.string().trim().max(80).optional(), mask: z.string().trim().regex(/^\d{0,4}$/).nullable().optional(),
      apr: z.number().min(0).max(100).optional(),
      min_payment: z.number().int().min(0).optional(), ...cardBits,
    }), req.body);
    const userId = uid(req);
    // Debts are entered as positive amounts owed; store as negative.
    const bal = ['credit', 'loan'].includes(b.type) && b.balance > 0 ? -b.balance : b.balance;
    const acct = run(db, `insert into accounts (user_id, name, institution, type, balance, apr, min_payment, mask, credit_limit, statement_day, due_day, rewards_rate, is_manual, sort) values (?,?,?,?,?,?,?,?,?,?,?,?,1,
      (select coalesce(max(sort),0)+1 from accounts where user_id=?))`, userId, b.name, b.institution || 'Manual', b.type, bal, b.apr ?? 0, b.min_payment ?? 0, b.mask || null, b.credit_limit ?? 0, b.statement_day ?? null, b.due_day ?? null, b.rewards_rate ?? 0, userId);
    run(db, 'insert into account_snapshots (account_id, date, balance) values (?,?,?)', acct.id, today(), bal);
    res.status(201).json(get(db, 'select * from accounts where id=?', acct.id));
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), aid = id(req.params.id);
    const acct = get<any>(db, 'select * from accounts where id=? and user_id=?', aid, userId);
    if (!acct) throw new HttpError(404, 'Account not found');
    const b = parse(z.object({
      name: z.string().trim().min(1).max(80).optional(),
      type: z.enum(ACCOUNT_TYPES).optional(),
      institution: z.string().trim().max(80).optional(),
      is_hidden: z.boolean().optional(), mask: z.string().trim().regex(/^\d{0,4}$/).nullable().optional(),
      in_networth: z.boolean().optional(),
      balance: z.number().int().optional(),
      apr: z.number().min(0).max(100).optional(),
      min_payment: z.number().int().min(0).optional(), savings_target: z.number().int().min(0).nullable().optional(), ...cardBits,
    }), req.body);
    run(db, `update accounts set name=?, type=?, institution=?, is_hidden=?, in_networth=?, balance=?, apr=?, min_payment=?, mask=?, credit_limit=?, statement_day=?, due_day=?, rewards_rate=? where id=?`,
      b.name ?? acct.name, b.type ?? acct.type, b.institution ?? acct.institution,
      b.is_hidden === undefined ? acct.is_hidden : b.is_hidden, b.in_networth === undefined ? acct.in_networth : b.in_networth,
      b.balance !== undefined && acct.item_id == null ? b.balance : acct.balance, b.apr ?? acct.apr, b.min_payment ?? acct.min_payment, b.mask === undefined || acct.item_id != null ? acct.mask : b.mask || null,
      b.credit_limit ?? acct.credit_limit, b.statement_day === undefined ? acct.statement_day : b.statement_day, b.due_day === undefined ? acct.due_day : b.due_day, b.rewards_rate ?? acct.rewards_rate, aid);
    if (b.savings_target !== undefined) run(db, 'update accounts set savings_target=? where id=?', b.savings_target || null, aid);
    if (b.balance !== undefined && acct.item_id == null) {
      run(db, 'insert into account_snapshots (account_id, date, balance) values (?,?,?) on conflict(account_id, date) do update set balance=excluded.balance', aid, today(), b.balance);
    }
    res.json(get(db, 'select * from accounts where id=?', aid));
  });

  /** What would be lost if this account were deleted. */
  r.get('/:id/usage', (req, res) => {
    const userId = uid(req), aid = id(req.params.id);
    if (!get(db, 'select 1 x from accounts where id=? and user_id=?', aid, userId)) throw new HttpError(404, 'Account not found');
    res.json({
      transactions: get<{ n: number }>(db, 'select count(*) n from transactions where account_id=?', aid)!.n,
      bills: get<{ n: number }>(db, 'select count(*) n from recurring where account_id=? and user_id=?', aid, userId)!.n,
      capture_default: get<any>(db, 'select capture_account_id c from users where id=?', userId)?.c === aid,
    });
  });

  /**
   * Delete an account. Its transactions go with it unless move_to names another account, in which
   * case they are moved there (and that account's balance takes them) before the account is removed.
   */
  r.delete('/:id', (req, res) => {
    const userId = uid(req), aid = id(req.params.id);
    const acct = get<any>(db, 'select * from accounts where id=? and user_id=?', aid, userId);
    if (!acct) throw new HttpError(404, 'Account not found');
    if (acct.item_id != null) throw new HttpError(400, 'Disconnect the bank in Settings to remove linked accounts, or hide this account instead.');
    const to = req.query.move_to ? id(String(req.query.move_to)) : null;
    let moved = 0, removed = 0;
    tx(db, () => {
      if (to !== null) {
        if (to === aid) throw new HttpError(400, 'Pick a different account to move the transactions to');
        const dest = get<any>(db, 'select * from accounts where id=? and user_id=?', to, userId);
        if (!dest) throw new HttpError(400, 'Unknown account');
        const sum = get<{ s: number }>(db, 'select coalesce(sum(amount),0) s from transactions where account_id=?', aid)!.s;
        moved = run(db, 'update transactions set account_id=? where account_id=?', to, aid).changes;
        if (dest.item_id == null && sum) run(db, 'update accounts set balance = balance + ? where id=?', sum, to);
        run(db, 'update recurring set account_id=? where account_id=? and user_id=?', to, aid, userId);
        if (get<any>(db, 'select capture_account_id c from users where id=?', userId)?.c === aid) run(db, 'update users set capture_account_id=? where id=?', to, userId);
      } else {
        removed = get<{ n: number }>(db, 'select count(*) n from transactions where account_id=?', aid)!.n;
        run(db, 'update users set capture_account_id=null where id=? and capture_account_id=?', userId, aid);
      }
      run(db, 'delete from accounts where id=?', aid);
    });
    res.json({ ok: true, moved, removed });
  });

  return r;
}
