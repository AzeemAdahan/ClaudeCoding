import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse } from '../util.js';
import { decrypt } from '../crypto.js';
import { PlaidError } from '../plaid.js';
import { accountFingerprint, exchange, scheduleFollowUpSyncs, storeItem, syncItem, syncUser, type Ctx, type ItemRow } from '../sync.js';

const wrap = (e: unknown): never => {
  if (e instanceof PlaidError) throw new HttpError(e.status === 503 ? 503 : 502, e.message, e.code);
  throw e;
};

export function plaidRouter(ctx: Ctx) {
  const { db, plaid, config } = ctx;
  const r = Router();

  r.get('/items', (req, res) => {
    res.json(all(db, `select i.id, i.institution_name, i.institution_id, i.status, i.error, i.last_synced_at, i.created_at,
      (select count(*) from accounts a where a.item_id=i.id) account_count from plaid_items i where i.user_id=? order by i.id`, uid(req)));
  });

  r.post('/link-token', async (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ item_id: z.number().int().optional() }), req.body ?? {});
    try {
      let accessToken: string | undefined;
      if (b.item_id) {
        const it = get<ItemRow>(db, 'select * from plaid_items where id=? and user_id=?', b.item_id, userId);
        if (!it) throw new HttpError(404, 'Connection not found');
        accessToken = decrypt(it.access_token_enc, config.secret);
      }
      res.json({ link_token: await plaid.createLinkToken({ userId: String(userId), accessToken }) });
    } catch (e) { wrap(e); }
  });

  r.post('/exchange', async (req, res) => {
    const userId = uid(req);
    const { public_token } = parse(z.object({ public_token: z.string().min(10) }), req.body);
    try {
      const ex = await exchange(ctx, public_token);
      const fps = ex.accounts.map((a) => accountFingerprint(a, ex.institutionId));
      const dup = fps.length ? get(db, `select 1 x from accounts where user_id=? and fingerprint in (${fps.map(() => '?').join(',')})`, userId, ...fps) : null;
      if (dup) {
        await plaid.removeItem(ex.access_token).catch(() => {});
        throw new HttpError(409, 'That bank is already connected.');
      }
      const item = await storeItem(ctx, userId, ex);
      let result;
      try { result = await syncItem(ctx, item); } catch { /* first sync may lag; status is shown on the card */ }
      scheduleFollowUpSyncs(ctx, item);
      res.status(201).json({ item_id: item.id, result });
    } catch (e) { wrap(e); }
  });

  r.post('/sync', async (req, res) => {
    res.json({ results: await syncUser(ctx, uid(req)) });
  });

  r.post('/items/:id/sync', async (req, res) => {
    const userId = uid(req);
    const it = get<ItemRow>(db, 'select * from plaid_items where id=? and user_id=?', id(req.params.id), userId);
    if (!it) throw new HttpError(404, 'Connection not found');
    try { res.json(await syncItem(ctx, it)); } catch (e) { wrap(e); }
  });

  /** Disconnect a bank. keep_data=true keeps accounts and history as manual accounts. */
  r.delete('/items/:id', async (req, res) => {
    const userId = uid(req), iid = id(req.params.id);
    const it = get<ItemRow>(db, 'select * from plaid_items where id=? and user_id=?', iid, userId);
    if (!it) throw new HttpError(404, 'Connection not found');
    try { await plaid.removeItem(decrypt(it.access_token_enc, config.secret)); } catch (e) {
      // An item Plaid has already dropped shouldn't block cleanup.
      if (!(e instanceof PlaidError) || !['ITEM_NOT_FOUND', 'INVALID_ACCESS_TOKEN'].includes(e.code)) wrap(e);
    }
    const keep = req.query.keep_data === 'true';
    tx(db, () => {
      if (keep) {
        run(db, `update accounts set item_id=null, plaid_account_id=null, fingerprint=null, is_manual=1, institution=coalesce(institution,?) where item_id=?`, it.institution_name, iid);
        run(db, 'update transactions set plaid_id=null where account_id in (select id from accounts where user_id=? and is_manual=1) and plaid_id is not null', userId);
        run(db, 'delete from plaid_items where id=?', iid);
      } else {
        run(db, 'delete from plaid_items where id=?', iid); // cascades accounts -> transactions
      }
    });
    res.json({ ok: true });
  });

  return r;
}
