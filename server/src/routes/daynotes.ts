import { Router } from 'express';
import { z } from 'zod';
import { all, get, run } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, parse } from '../util.js';
import type { Ctx } from '../sync.js';

const day = /^\d{4}-\d{2}-\d{2}$/;

/** A line or two about a day, like "birthday dinner", so a spike makes sense later. */
export function dayNotesRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const month = String(req.query.month ?? '');
    if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, 'month must look like 2026-12');
    res.json(all(db, 'select date, note from day_notes where user_id=? and date like ? order by date', uid(req), `${month}-%`));
  });

  r.put('/:date', (req, res) => {
    const userId = uid(req);
    if (!day.test(req.params.date)) throw new HttpError(400, 'Bad date');
    const { note } = parse(z.object({ note: z.string().max(500) }), req.body);
    const text = note.trim();
    if (!text) { run(db, 'delete from day_notes where user_id=? and date=?', userId, req.params.date); res.json({ date: req.params.date, note: '' }); return; }
    run(db, 'insert into day_notes (user_id, date, note) values (?,?,?) on conflict(user_id, date) do update set note=excluded.note', userId, req.params.date, text);
    res.json(get(db, 'select date, note from day_notes where user_id=? and date=?', userId, req.params.date));
  });

  return r;
}
