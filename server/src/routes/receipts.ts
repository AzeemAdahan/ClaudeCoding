import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, type DB } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse } from '../util.js';
import type { Ctx } from '../sync.js';

const MAX_PER_TX = 6;
const dataUrl = (max: number) => z.string().max(max).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'That is not a picture');

/** Delete the pictures of transactions that are going away. */
export function dropReceipts(db: DB, txIds: number[]) {
  if (!txIds.length) return;
  run(db, `delete from receipts where tx_id in (${txIds.map(() => '?').join(',')})`, ...txIds);
}

/** Receipt photos. The browser shrinks each one first, so a receipt is about 100 to 250 KB. */
export function receiptsRouter({ db }: Ctx) {
  const r = Router();
  const ownedTx = (userId: number, txId: number) => {
    if (!get(db, 'select 1 x from transactions where id=? and user_id=?', txId, userId)) throw new HttpError(404, 'Transaction not found');
  };

  r.get('/tx/:txid', (req, res) => {
    const userId = uid(req), txId = id(req.params.txid);
    ownedTx(userId, txId);
    res.json(all(db, 'select id, mime, thumb, created_at from receipts where tx_id=? and user_id=? order by id', txId, userId));
  });

  r.post('/tx/:txid', (req, res) => {
    const userId = uid(req), txId = id(req.params.txid);
    ownedTx(userId, txId);
    const b = parse(z.object({ data: dataUrl(900_000), thumb: dataUrl(60_000) }), req.body);
    if ((get<{ n: number }>(db, 'select count(*) n from receipts where tx_id=?', txId)?.n ?? 0) >= MAX_PER_TX) throw new HttpError(400, `Up to ${MAX_PER_TX} pictures per purchase`);
    const mime = b.data.slice(5, b.data.indexOf(';'));
    const row = run(db, 'insert into receipts (user_id, tx_id, mime, thumb, data) values (?,?,?,?,?)', userId, txId, mime, b.thumb, b.data);
    res.status(201).json({ id: row.id, mime, thumb: b.thumb });
  });

  r.get('/:id', (req, res) => {
    const row = get<any>(db, 'select id, mime, data from receipts where id=? and user_id=?', id(req.params.id), uid(req));
    if (!row) throw new HttpError(404, 'Picture not found');
    res.json(row);
  });

  r.delete('/:id', (req, res) => {
    run(db, 'delete from receipts where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });

  return r;
}
