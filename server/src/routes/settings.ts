import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, parse } from '../util.js';
import { decrypt } from '../crypto.js';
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
    res.json(get(db, 'select id, name, is_demo, currency from users where id=?', userId));
  });

  /** Everything you own, as one JSON file. */
  r.get('/export', (req, res) => {
    const userId = uid(req);
    const t = (name: string, extra = '') => all(db, `select * from ${name} where user_id=? ${extra}`, userId);
    const dump = {
      exported_at: new Date().toISOString(), version: 1,
      accounts: all(db, 'select id, name, institution, type, subtype, mask, balance, is_manual, is_hidden, in_networth from accounts where user_id=?', userId),
      categories: t('categories'),
      transactions: all(db, 'select id, account_id, date, amount, name, merchant, category_id, notes, tags, pending, excluded from transactions where user_id=? order by date', userId),
      rules: t('rules'), budgets: t('budgets'), recurring: t('recurring'), goals: t('goals'),
      dashboards: all(db, 'select d.*, (select json_group_array(json_object(\'type\', w.type, \'title\', w.title, \'span\', w.span, \'config\', json(w.config))) from widgets w where w.dashboard_id=d.id) widgets from dashboards d where d.user_id=?', userId),
    };
    res.setHeader('content-disposition', 'attachment; filename="ledger-backup.json"');
    res.json(dump);
  });

  /** Wipe financial data but keep the account and Plaid connections' ability to re-sync from scratch. */
  r.post('/reset', (req, res) => {
    const userId = uid(req);
    parse(z.object({ confirm: z.literal('RESET') }), req.body);
    tx(db, () => {
      for (const tbl of ['transactions', 'rules', 'budgets', 'recurring', 'goals', 'dashboards', 'categories']) run(db, `delete from ${tbl} where user_id=?`, userId);
      run(db, 'delete from accounts where user_id=? and item_id is null', userId);
      run(db, 'update plaid_items set cursor=null where user_id=?', userId);
      seedCategories(db, userId);
      seedDashboards(db, userId);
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
