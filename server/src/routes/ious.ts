import { Router } from 'express';
import { z } from 'zod';
import { all, get, run } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse, today } from '../util.js';
import type { Ctx } from '../sync.js';

/** Money lent and borrowed between you and other people. Positive means they owe you; negative means you owe them. */
export function iousRouter({ db }: Ctx) {
  const r = Router();
  const body = z.object({
    person: z.string().trim().min(1).max(60), amount: z.number().int().refine((n) => n !== 0), note: z.string().trim().max(200).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), settled: z.boolean().optional(),
  });

  r.get('/', (req, res) => {
    const items = all<any>(db, 'select * from ious where user_id=? order by settled, date desc, id desc', uid(req));
    const people = new Map<string, number>();
    for (const i of items) if (!i.settled) people.set(i.person, (people.get(i.person) ?? 0) + i.amount);
    const summary = [...people].map(([person, net]) => ({ person, net })).filter((p) => p.net !== 0).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    res.json({
      items, summary,
      owed_to_you: summary.reduce((s, p) => s + Math.max(0, p.net), 0),
      you_owe: summary.reduce((s, p) => s + Math.max(0, -p.net), 0),
    });
  });

  r.post('/', (req, res) => {
    const b = parse(body, req.body);
    const row = run(db, 'insert into ious (user_id, person, amount, note, date) values (?,?,?,?,?)', uid(req), b.person, b.amount, b.note ?? '', b.date ?? today());
    res.status(201).json(get(db, 'select * from ious where id=?', row.id));
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), iid = id(req.params.id);
    const x = get<any>(db, 'select * from ious where id=? and user_id=?', iid, userId);
    if (!x) throw new HttpError(404, 'Not found');
    const b = parse(body.partial(), req.body);
    run(db, 'update ious set person=?, amount=?, note=?, date=?, settled=? where id=?', b.person ?? x.person, b.amount ?? x.amount, b.note ?? x.note, b.date ?? x.date, b.settled === undefined ? x.settled : b.settled, iid);
    res.json(get(db, 'select * from ious where id=?', iid));
  });

  r.post('/settle-person', (req, res) => {
    const b = parse(z.object({ person: z.string() }), req.body);
    res.json({ changed: run(db, 'update ious set settled=1 where user_id=? and person=?', uid(req), b.person).changes });
  });

  r.delete('/:id', (req, res) => {
    run(db, 'delete from ious where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });

  return r;
}
