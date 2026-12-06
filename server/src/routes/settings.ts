import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, parse } from '../util.js';
import { decrypt, hashPasscode, sha256, verifyPasscode } from '../crypto.js';
import { newCaptureToken } from './capture.js';
import { seedPlan } from '../plan.js';
import { addWidgets } from '../dashboards.js';
import { seedCategories } from '../categories.js';
import { seedDashboards } from '../dashboards.js';
import type { Ctx, ItemRow } from '../sync.js';

export function settingsRouter({ db, plaid, config }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const userId = uid(req);
    const counts = get<any>(db, `select (select count(*) from transactions where user_id=?) transactions, (select count(*) from accounts where user_id=?) accounts,
      (select count(*) from plaid_items where user_id=?) connections`, userId, userId, userId);
    res.json({ user: req.user, counts, plaid: { configured: config.plaid.configured, env: config.plaid.env } });
  });

  r.patch('/', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ name: z.string().trim().min(1).max(40).optional(), currency: z.string().length(3).toUpperCase().optional() }), req.body);
    const u = get<any>(db, 'select * from users where id=?', userId);
    run(db, 'update users set name=?, currency=? where id=?', b.name ?? u.name, b.currency ?? u.currency, userId);
    res.json(get(db, 'select id, name, is_demo, currency, onboarded from users where id=?', userId));
  });

  r.post('/passcode', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ current: z.string().max(100), next: z.string().min(6, 'Use at least 6 characters').max(100) }), req.body);
    const u = get<any>(db, 'select passcode_hash from users where id=?', userId);
    if (u?.passcode_hash && !verifyPasscode(b.current, u.passcode_hash)) throw new HttpError(401, 'Current passcode is not right');
    run(db, 'update users set passcode_hash=? where id=?', hashPasscode(b.next), userId);
    res.json({ ok: true });
  });

  // ---- iPhone capture: a personal key that lets a Shortcuts automation add transactions ----
  r.get('/capture', (req, res) => {
    const u = get<any>(db, 'select capture_hash, capture_account_id from users where id=?', uid(req));
    res.json({ enabled: Boolean(u?.capture_hash), account_id: u?.capture_account_id ?? null });
  });
  r.post('/capture/token', (req, res) => {
    const token = newCaptureToken();
    run(db, 'update users set capture_hash=? where id=?', sha256(token), uid(req));
    res.json({ token });
  });
  r.delete('/capture/token', (req, res) => {
    run(db, 'update users set capture_hash=null where id=?', uid(req));
    res.json({ ok: true });
  });
  r.patch('/capture', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ account_id: z.number().int().nullable() }), req.body);
    if (b.account_id && !get(db, 'select 1 x from accounts where id=? and user_id=?', b.account_id, userId)) throw new HttpError(400, 'Unknown account');
    run(db, 'update users set capture_account_id=? where id=?', b.account_id, userId);
    res.json({ ok: true });
  });

  const exportData = (userId: number) => {
    const t = (name: string) => all(db, `select * from ${name} where user_id=?`, userId);
    return {
      exported_at: new Date().toISOString(), version: 3, app: 'ledger',
      accounts: all(db, 'select id, name, institution, type, subtype, mask, balance, is_hidden, in_networth, apr, min_payment, credit_limit, statement_day, due_day, rewards_rate, savings_target from accounts where user_id=?', userId),
      account_snapshots: all(db, 'select s.account_id, s.date, s.balance from account_snapshots s join accounts a on a.id=s.account_id where a.user_id=?', userId),
      categories: t('categories'),
      transactions: all(db, 'select id, account_id, date, amount, name, merchant, category_id, cat_source, category_locked, notes, tags, pending, excluded, needs_review, trip_id, trip_cat, recurring_id from transactions where user_id=? order by date', userId),
      rules: t('rules'), budgets: t('budgets'), recurring: t('recurring'), goals: t('goals'),
      goal_entries: all(db, 'select e.goal_id, e.date, e.amount, e.note from goal_entries e join goals g on g.id=e.goal_id where g.user_id=?', userId),
      plan_items: t('plan_items'),
      plan_checks: all(db, 'select c.item_id, c.period_key from plan_checks c join plan_items i on i.id=c.item_id where i.user_id=?', userId),
      ious: t('ious'),
      trips: t('trips'),
      trip_lines: all(db, 'select l.trip_id, l.category, l.planned from trip_lines l join trips t on t.id=l.trip_id where t.user_id=?', userId),
      trip_people: all(db, 'select p.id, p.trip_id, p.name, p.is_me, p.sort from trip_people p join trips t on t.id=p.trip_id where t.user_id=?', userId),
      trip_expenses: all(db, 'select e.id, e.trip_id, e.tx_id, e.date, e.merchant, e.amount, e.paid_by, e.trip_cat, e.mode, e.note from trip_expenses e join trips t on t.id=e.trip_id where t.user_id=?', userId),
      trip_shares: all(db, 'select s.expense_id, s.person_id, s.amount from trip_shares s join trip_expenses e on e.id=s.expense_id join trips t on t.id=e.trip_id where t.user_id=?', userId),
      trip_payments: all(db, 'select p.trip_id, p.from_person, p.to_person, p.amount, p.date, p.note from trip_payments p join trips t on t.id=p.trip_id where t.user_id=?', userId),
      receipts: all(db, 'select tx_id, mime, thumb, data from receipts where user_id=?', userId),
      day_notes: all(db, 'select date, note from day_notes where user_id=? order by date', userId),
      dashboards: all<any>(db, 'select * from dashboards where user_id=? order by sort, id', userId).map((d) => ({
        ...d, widgets: all<any>(db, 'select type, title, span, config, sort from widgets where dashboard_id=? order by sort, id', d.id).map((w) => ({ ...w, config: JSON.parse(w.config || '{}') })),
      })),
    };
  };

  /** Everything you own, as one JSON file. */
  r.get('/export', (req, res) => {
    res.setHeader('content-disposition', 'attachment; filename="finance-pro-backup.json"');
    res.json(exportData(uid(req)));
  });

  /** Replace everything with the contents of a backup file. Used to move between machines. */
  r.post('/import', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ confirm: z.literal('RESTORE'), data: z.object({ app: z.literal('ledger'), version: z.number() }).passthrough() }), req.body);
    const d = b.data as any;
    const arr = (k: string): any[] => (Array.isArray(d[k]) ? d[k] : []);
    const n = (v: unknown, dflt = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : dflt);
    const t = (v: unknown, dflt = '') => (typeof v === 'string' ? v : dflt);
    const counts = { accounts: 0, transactions: 0 };
    tx(db, () => {
      for (const tbl of ['transactions', 'rules', 'budgets', 'recurring', 'goals', 'dashboards', 'categories', 'plan_items', 'ious', 'trips', 'day_notes']) run(db, `delete from ${tbl} where user_id=?`, userId);
      run(db, 'delete from accounts where user_id=? and item_id is null', userId);
      const trip = new Map<number, number>();
      for (const x of arr('trips')) trip.set(x.id, run(db, 'insert into trips (user_id, name, destination, start_date, end_date, budget, travelers, icon, color, notes) values (?,?,?,?,?,?,?,?,?,?)', userId, t(x.name, 'Trip'), t(x.destination), t(x.start_date), t(x.end_date), n(x.budget), Math.max(1, n(x.travelers, 1)), t(x.icon, 'plane'), t(x.color, '#2a6fdb'), t(x.notes)).id);
      for (const l of arr('trip_lines')) if (trip.has(l.trip_id)) run(db, 'insert or replace into trip_lines (trip_id, category, planned) values (?,?,?)', trip.get(l.trip_id), t(l.category), n(l.planned));
      const cat = new Map<number, number>(), acct = new Map<number, number>(), goal = new Map<number, number>(), item = new Map<number, number>();
      for (const c of arr('categories')) cat.set(c.id, run(db, 'insert into categories (user_id, name, kind, color, icon, sort) values (?,?,?,?,?,?)', userId, t(c.name, 'Category'), ['income', 'expense', 'transfer'].includes(c.kind) ? c.kind : 'expense', t(c.color, '#8b95a7'), t(c.icon, 'tag'), n(c.sort)).id);
      for (const a of arr('accounts')) {
        acct.set(a.id, run(db, `insert into accounts (user_id, name, institution, type, subtype, mask, balance, is_manual, is_hidden, in_networth, apr, min_payment, credit_limit, statement_day, due_day, rewards_rate, savings_target) values (?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)`,
          userId, t(a.name, 'Account'), t(a.institution, 'Manual'), t(a.type, 'checking'), a.subtype ?? null, a.mask ?? null, n(a.balance), n(a.is_hidden), n(a.in_networth, 1), n(a.apr), n(a.min_payment), n(a.credit_limit), a.statement_day ?? null, a.due_day ?? null, n(a.rewards_rate), typeof a.savings_target === 'number' ? a.savings_target : null).id);
        counts.accounts++;
      }
      for (const s of arr('account_snapshots')) if (acct.has(s.account_id)) run(db, 'insert or replace into account_snapshots (account_id, date, balance) values (?,?,?)', acct.get(s.account_id), t(s.date), n(s.balance));
      const txMap = new Map<number, number>();
      for (const x of arr('transactions')) {
        if (!acct.has(x.account_id)) continue;
        txMap.set(x.id, run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, cat_source, category_locked, notes, tags, pending, excluded, needs_review, trip_id, trip_cat, is_manual) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
          userId, acct.get(x.account_id), t(x.date), n(x.amount), t(x.name, 'Transaction'), t(x.merchant, t(x.name, 'Transaction')), cat.get(x.category_id) ?? null, x.cat_source ?? null, n(x.category_locked), t(x.notes), t(x.tags), n(x.pending), n(x.excluded), n(x.needs_review), trip.get(x.trip_id) ?? null, x.trip_cat ?? null).id);
        counts.transactions++;
      }
      // Trip splits and receipt pictures hang off the transactions and trips restored above.
      const person = new Map<number, number>(), expense = new Map<number, number>();
      for (const p of arr('trip_people')) if (trip.has(p.trip_id)) person.set(p.id, run(db, 'insert into trip_people (trip_id, name, is_me, sort) values (?,?,?,?)', trip.get(p.trip_id), t(p.name, 'Traveler'), n(p.is_me), n(p.sort)).id);
      for (const e of arr('trip_expenses')) {
        if (!trip.has(e.trip_id) || !person.has(e.paid_by)) continue;
        if (e.tx_id != null && !txMap.has(e.tx_id)) continue;
        expense.set(e.id, run(db, 'insert into trip_expenses (trip_id, tx_id, date, merchant, amount, paid_by, trip_cat, mode, note) values (?,?,?,?,?,?,?,?,?)',
          trip.get(e.trip_id), e.tx_id == null ? null : txMap.get(e.tx_id), t(e.date), t(e.merchant, 'Expense'), n(e.amount), person.get(e.paid_by), t(e.trip_cat, 'Other'), t(e.mode, 'equal'), t(e.note)).id);
      }
      for (const sh of arr('trip_shares')) if (expense.has(sh.expense_id) && person.has(sh.person_id)) run(db, 'insert or replace into trip_shares (expense_id, person_id, amount) values (?,?,?)', expense.get(sh.expense_id), person.get(sh.person_id), n(sh.amount));
      for (const p of arr('trip_payments')) if (trip.has(p.trip_id) && person.has(p.from_person) && person.has(p.to_person)) run(db, 'insert into trip_payments (trip_id, from_person, to_person, amount, date, note) values (?,?,?,?,?,?)', trip.get(p.trip_id), person.get(p.from_person), person.get(p.to_person), n(p.amount), t(p.date), t(p.note));
      for (const dn of arr('day_notes')) if (/^\d{4}-\d{2}-\d{2}$/.test(t(dn.date)) && t(dn.note).trim()) run(db, 'insert or replace into day_notes (user_id, date, note) values (?,?,?)', userId, dn.date, t(dn.note).slice(0, 500));
      for (const rc of arr('receipts')) if (txMap.has(rc.tx_id) && typeof rc.data === 'string') run(db, 'insert into receipts (user_id, tx_id, mime, thumb, data) values (?,?,?,?,?)', userId, txMap.get(rc.tx_id), t(rc.mime, 'image/jpeg'), t(rc.thumb), rc.data);
      for (const x of arr('rules')) run(db, 'insert into rules (user_id, field, op, pattern, category_id, rename_to, sort) values (?,?,?,?,?,?,?)', userId, x.field === 'name' ? 'name' : 'merchant', ['contains', 'equals', 'starts'].includes(x.op) ? x.op : 'contains', t(x.pattern), cat.get(x.category_id) ?? null, x.rename_to ?? null, n(x.sort));
      for (const x of arr('budgets')) if (cat.has(x.category_id)) run(db, 'insert or replace into budgets (user_id, category_id, amount, rollover) values (?,?,?,?)', userId, cat.get(x.category_id), n(x.amount), n(x.rollover));
      const recMap = new Map<number, number>();
      for (const x of arr('recurring')) recMap.set(x.id, run(db, `insert into recurring (user_id, name, kind, amount, prev_amount, frequency, next_due, last_paid, category_id, account_id, match_pattern, status, auto_detected, url, notes, auto_post) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        userId, t(x.name), t(x.kind, 'bill'), n(x.amount), x.prev_amount ?? null, t(x.frequency, 'monthly'), t(x.next_due), x.last_paid ?? null, cat.get(x.category_id) ?? null, acct.get(x.account_id) ?? null, x.match_pattern ?? null, t(x.status, 'active'), n(x.auto_detected), x.url ?? null, t(x.notes), n(x.auto_post)).id);
      for (const x of arr('transactions')) if (x.recurring_id != null && txMap.has(x.id) && recMap.has(x.recurring_id)) run(db, 'update transactions set recurring_id=? where id=?', recMap.get(x.recurring_id)!, txMap.get(x.id)!);
      for (const x of arr('goals')) goal.set(x.id, run(db, 'insert into goals (user_id, name, target, saved, target_date, color, icon, archived) values (?,?,?,?,?,?,?,?)', userId, t(x.name), n(x.target), n(x.saved), x.target_date ?? null, t(x.color, '#2f7d4f'), t(x.icon, 'target'), n(x.archived)).id);
      for (const e of arr('goal_entries')) if (goal.has(e.goal_id)) run(db, 'insert into goal_entries (goal_id, date, amount, note) values (?,?,?,?)', goal.get(e.goal_id), t(e.date), n(e.amount), t(e.note));
      for (const x of arr('plan_items')) item.set(x.id, run(db, `insert into plan_items (user_id, title, note, icon, period, day, due_date, time_of_day, goal_id, amount, sort, created_at) values (?,?,?,?,?,?,?,?,?,?,?,?)`,
        userId, t(x.title), t(x.note), t(x.icon, 'check'), t(x.period, 'daily'), x.day ?? null, x.due_date ?? null, t(x.time_of_day, 'anytime'), goal.get(x.goal_id) ?? null, x.amount ?? null, n(x.sort), t(x.created_at, new Date().toISOString().slice(0, 19).replace('T', ' '))).id);
      for (const c of arr('plan_checks')) if (item.has(c.item_id)) run(db, 'insert or ignore into plan_checks (item_id, period_key) values (?,?)', item.get(c.item_id), t(c.period_key));
      for (const x of arr('ious')) run(db, 'insert into ious (user_id, person, amount, note, date, settled) values (?,?,?,?,?,?)', userId, t(x.person), n(x.amount), t(x.note), t(x.date), n(x.settled));
      for (const dsh of arr('dashboards')) {
        const did = run(db, 'insert into dashboards (user_id, name, icon, sort) values (?,?,?,?)', userId, t(dsh.name, 'Dashboard'), t(dsh.icon, 'layout-dashboard'), n(dsh.sort)).id;
        addWidgets(db, did, (Array.isArray(dsh.widgets) ? dsh.widgets : []).map((w: any) => ({ type: t(w.type), title: t(w.title), span: n(w.span, 6), config: typeof w.config === 'object' && w.config ? w.config : {} })));
      }
    });
    res.json({ ok: true, ...counts });
  });

  /** Wipe financial data but keep the account and Plaid connections' ability to re-sync from scratch. */
  r.post('/reset', (req, res) => {
    const userId = uid(req);
    parse(z.object({ confirm: z.literal('RESET') }), req.body);
    tx(db, () => {
      for (const tbl of ['transactions', 'rules', 'budgets', 'recurring', 'goals', 'dashboards', 'categories', 'plan_items', 'ious', 'trips', 'day_notes']) run(db, `delete from ${tbl} where user_id=?`, userId);
      run(db, 'delete from accounts where user_id=? and item_id is null', userId);
      run(db, 'update plaid_items set cursor=null where user_id=?', userId);
      seedCategories(db, userId);
      seedDashboards(db, userId);
      seedPlan(db, userId);
    });
    res.json({ ok: true });
  });

  /** Delete the account entirely, releasing every Plaid connection. */
  r.post('/delete-account', async (req, res) => {
    const userId = uid(req);
    parse(z.object({ confirm: z.literal('DELETE') }), req.body);
    const items = all<ItemRow>(db, 'select * from plaid_items where user_id=?', userId);
    for (const it of items) await plaid.removeItem(decrypt(it.access_token_enc, config.secret)).catch(() => {});
    run(db, 'delete from users where id=?', userId);
    res.clearCookie('ledger_session', { path: '/' });
    res.json({ ok: true });
  });

  void HttpError;
  return r;
}
