import { Router } from 'express';
import { z } from 'zod';
import { all, get, run } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse, today } from '../util.js';
import type { Ctx } from '../sync.js';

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

  r.post('/', (req, res) => {
    const b = parse(z.object({
      name: z.string().trim().min(1).max(80),
      type: z.enum(ACCOUNT_TYPES),
      balance: z.number().int(),
      institution: z.string().trim().max(80).optional(), mask: z.string().trim().regex(/^\d{0,4}$/).nullable().optional(),
      apr: z.number().min(0).max(100).optional(),
      min_payment: z.number().int().min(0).optional(),
    }), req.body);
    const userId = uid(req);
    // Debts are entered as positive amounts owed; store as negative.
    const bal = ['credit', 'loan'].includes(b.type) && b.balance > 0 ? -b.balance : b.balance;
    const acct = run(db, `insert into accounts (user_id, name, institution, type, balance, apr, min_payment, mask, is_manual, sort) values (?,?,?,?,?,?,?,?,1,
      (select coalesce(max(sort),0)+1 from accounts where user_id=?))`, userId, b.name, b.institution || 'Manual', b.type, bal, b.apr ?? 0, b.min_payment ?? 0, b.mask || null, userId);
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
      min_payment: z.number().int().min(0).optional(),
    }), req.body);
    run(db, `update accounts set name=?, type=?, institution=?, is_hidden=?, in_networth=?, balance=?, apr=?, min_payment=?, mask=? where id=?`,
      b.name ?? acct.name, b.type ?? acct.type, b.institution ?? acct.institution,
      b.is_hidden === undefined ? acct.is_hidden : b.is_hidden, b.in_networth === undefined ? acct.in_networth : b.in_networth,
      b.balance !== undefined && acct.item_id == null ? b.balance : acct.balance, b.apr ?? acct.apr, b.min_payment ?? acct.min_payment, b.mask === undefined || acct.item_id != null ? acct.mask : b.mask || null, aid);
    if (b.balance !== undefined && acct.item_id == null) {
      run(db, 'insert into account_snapshots (account_id, date, balance) values (?,?,?) on conflict(account_id, date) do update set balance=excluded.balance', aid, today(), b.balance);
    }
    res.json(get(db, 'select * from accounts where id=?', aid));
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), aid = id(req.params.id);
    const acct = get<any>(db, 'select * from accounts where id=? and user_id=?', aid, userId);
    if (!acct) throw new HttpError(404, 'Account not found');
    if (acct.item_id != null) throw new HttpError(400, 'Disconnect the bank in Settings to remove linked accounts, or hide this account instead.');
    run(db, 'delete from accounts where id=?', aid);
    res.json({ ok: true });
  });

  return r;
}
