import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx, type DB } from '../db.js';
import { uid } from '../auth.js';
import { applyRulesToAll, seedCategories } from '../categories.js';
import { HttpError, id, parse } from '../util.js';
import type { Ctx } from '../sync.js';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Move everything from some categories into one, combine their budgets, then remove the emptied ones. */
export function mergeCategories(db: DB, userId: number, fromIds: number[], intoId: number, name?: string) {
  const ids = [...new Set(fromIds)].filter((x) => x !== intoId);
  const into = get<any>(db, 'select * from categories where id=? and user_id=?', intoId, userId);
  if (!into) throw new HttpError(404, 'Category not found');
  const froms = ids.map((x) => get<any>(db, 'select * from categories where id=? and user_id=?', x, userId));
  if (froms.some((f) => !f)) throw new HttpError(404, 'Category not found');
  if (froms.some((f) => f.kind !== into.kind)) throw new HttpError(400, 'Only categories of the same type can be combined');
  const newName = name?.trim();
  if (newName && get(db, `select 1 x from categories where user_id=? and lower(name)=lower(?) and id != ? and id not in (${ids.concat(0).join(',')})`, userId, newName, intoId)) throw new HttpError(409, 'A category with that name already exists');
  let moved = 0;
  tx(db, () => {
    for (const f of ids) {
      moved += run(db, 'update transactions set category_id=? where category_id=? and user_id=?', intoId, f, userId).changes;
      run(db, 'update rules set category_id=? where category_id=? and user_id=?', intoId, f, userId);
      run(db, 'update recurring set category_id=? where category_id=? and user_id=?', intoId, f, userId);
      // Two budgets for one thing become one budget that adds them up.
      const b = get<{ amount: number }>(db, 'select amount from budgets where category_id=? and user_id=?', f, userId);
      if (b) {
        if (get(db, 'select 1 x from budgets where category_id=? and user_id=?', intoId, userId)) run(db, 'update budgets set amount = amount + ? where category_id=? and user_id=?', b.amount, intoId, userId);
        else run(db, 'update budgets set category_id=? where category_id=? and user_id=?', intoId, f, userId);
      }
      run(db, 'delete from categories where id=?', f);
    }
    if (newName) run(db, 'update categories set name=? where id=?', newName, intoId);
  });
  return { moved, category: get(db, 'select * from categories where id=?', intoId) };
}

export function categoriesRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(all(db, `
      select c.*, (select count(*) from transactions t where t.category_id = c.id) tx_count
      from categories c where c.user_id=? order by case c.kind when 'expense' then 0 when 'income' then 1 else 2 end, c.sort, c.name`, uid(req)));
  });

  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ name: z.string().trim().min(1).max(40), kind: z.enum(['income', 'expense', 'transfer']), color: color.optional(), icon: z.string().max(40).optional() }), req.body);
    if (get(db, 'select 1 x from categories where user_id=? and lower(name)=lower(?)', userId, b.name)) throw new HttpError(409, 'A category with that name already exists');
    const row = run(db, 'insert into categories (user_id, name, kind, color, icon, sort) values (?,?,?,?,?,(select coalesce(max(sort),0)+1 from categories where user_id=?))',
      userId, b.name, b.kind, b.color ?? '#8b95a7', b.icon ?? 'tag', userId);
    res.status(201).json(get(db, 'select * from categories where id=?', row.id));
  });

  /** Put back any of the built in categories you removed. Existing ones are left alone. */
  r.post('/merge', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ from_ids: z.array(z.number().int()).min(1).max(40), into_id: z.number().int(), name: z.string().trim().min(1).max(40).optional() }), req.body);
    res.json(mergeCategories(db, userId, b.from_ids, b.into_id, b.name));
  });

  r.post('/restore-defaults', (req, res) => {
    const userId = uid(req);
    const before = get<{ n: number }>(db, 'select count(*) n from categories where user_id=?', userId)?.n ?? 0;
    seedCategories(db, userId);
    const after = get<{ n: number }>(db, 'select count(*) n from categories where user_id=?', userId)?.n ?? 0;
    res.json({ added: after - before });
  });

  /** Save a new order for the list. */
  r.post('/reorder', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ ids: z.array(z.number().int()).min(1).max(500) }), req.body);
    tx(db, () => b.ids.forEach((cid, i) => run(db, 'update categories set sort=? where id=? and user_id=?', i, cid, userId)));
    res.json({ ok: true });
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), cid = id(req.params.id);
    const c = get<any>(db, 'select * from categories where id=? and user_id=?', cid, userId);
    if (!c) throw new HttpError(404, 'Category not found');
    const b = parse(z.object({ name: z.string().trim().min(1).max(40).optional(), kind: z.enum(['income', 'expense', 'transfer']).optional(), color: color.optional(), icon: z.string().max(40).optional() }), req.body);
    if (b.name && b.name.toLowerCase() !== c.name.toLowerCase() && get(db, 'select 1 x from categories where user_id=? and lower(name)=lower(?)', userId, b.name)) throw new HttpError(409, 'A category with that name already exists');
    run(db, 'update categories set name=?, kind=?, color=?, icon=? where id=?', b.name ?? c.name, b.kind ?? c.kind, b.color ?? c.color, b.icon ?? c.icon, cid);
    res.json(get(db, 'select * from categories where id=?', cid));
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), cid = id(req.params.id);
    const reassign = req.query.reassign_to ? id(req.query.reassign_to) : null;
    if (!get(db, 'select 1 x from categories where id=? and user_id=?', cid, userId)) throw new HttpError(404, 'Category not found');
    tx(db, () => {
      if (reassign) {
        if (!get(db, 'select 1 x from categories where id=? and user_id=?', reassign, userId)) throw new HttpError(400, 'Unknown target category');
        run(db, 'update transactions set category_id=? where category_id=? and user_id=?', reassign, cid, userId);
        run(db, 'update rules set category_id=? where category_id=? and user_id=?', reassign, cid, userId);
        run(db, 'update recurring set category_id=? where category_id=? and user_id=?', reassign, cid, userId);
      }
      run(db, 'delete from categories where id=?', cid);
    });
    res.json({ ok: true });
  });

  return r;
}

export function rulesRouter({ db }: Ctx) {
  const r = Router();
  const body = z.object({
    field: z.enum(['merchant', 'name']).default('merchant'), op: z.enum(['contains', 'equals', 'starts']).default('contains'),
    pattern: z.string().trim().min(1).max(80), category_id: z.number().int().nullable().optional(), rename_to: z.string().trim().max(60).nullable().optional(),
  });

  r.get('/', (req, res) => {
    res.json(all(db, `select r.*, c.name category_name, c.color category_color from rules r left join categories c on c.id=r.category_id where r.user_id=? order by r.sort, r.id`, uid(req)));
  });
  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(body, req.body);
    if (!b.category_id && !b.rename_to) throw new HttpError(400, 'A rule needs a category or a new name');
    const row = run(db, 'insert into rules (user_id, field, op, pattern, category_id, rename_to, sort) values (?,?,?,?,?,?,(select coalesce(max(sort),0)+1 from rules where user_id=?))',
      userId, b.field, b.op, b.pattern, b.category_id ?? null, b.rename_to || null, userId);
    const changed = applyRulesToAll(db, userId);
    res.status(201).json({ ...get<any>(db, 'select * from rules where id=?', row.id), applied: changed });
  });
  r.patch('/:id', (req, res) => {
    const userId = uid(req), rid = id(req.params.id);
    if (!get(db, 'select 1 x from rules where id=? and user_id=?', rid, userId)) throw new HttpError(404, 'Rule not found');
    const b = parse(body, req.body);
    run(db, 'update rules set field=?, op=?, pattern=?, category_id=?, rename_to=? where id=?', b.field, b.op, b.pattern, b.category_id ?? null, b.rename_to || null, rid);
    res.json({ applied: applyRulesToAll(db, userId) });
  });
  r.delete('/:id', (req, res) => {
    run(db, 'delete from rules where id=? and user_id=?', id(req.params.id), uid(req));
    res.json({ ok: true });
  });
  r.post('/apply', (req, res) => res.json({ applied: applyRulesToAll(db, uid(req)) }));
  return r;
}
