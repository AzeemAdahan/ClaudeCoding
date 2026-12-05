import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse } from '../util.js';
import { KIND } from '../sql.js';
import { guessTripCat } from '../trips.js';
import { captureMany, captureTransaction } from './capture.js';
import { cleanMerchant, loadRules, matchRule } from '../categories.js';
import type { Ctx } from '../sync.js';

const FROM = `transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id`;

const filterSchema = z.object({
  q: z.string().optional(), account_id: z.coerce.number().int().optional(), category_id: z.string().optional(),
  kind: z.enum(['income', 'expense', 'transfer']).optional(), from: z.string().optional(), to: z.string().optional(),
  min: z.coerce.number().int().optional(), max: z.coerce.number().int().optional(), tag: z.string().optional(),
  sort: z.enum(['date', 'amount', 'merchant']).optional(), dir: z.enum(['asc', 'desc']).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(), offset: z.coerce.number().int().min(0).optional(),
  pending: z.string().optional(), excluded: z.string().optional(), review: z.string().optional(), no_income: z.string().optional(),
});

function buildWhere(req: Request) {
  const f = parse(filterSchema, req.query);
  const where = ['t.user_id = ?']; const params: (string | number)[] = [uid(req)];
  if (f.q) {
    where.push(`(t.merchant like ? or t.name like ? or t.notes like ? or t.tags like ?)`);
    const l = `%${f.q.replace(/[%_]/g, '')}%`; params.push(l, l, l, l);
  }
  if (f.account_id) { where.push('t.account_id = ?'); params.push(f.account_id); }
  if (f.category_id === 'none') where.push('t.category_id is null');
  else if (f.category_id) { where.push('t.category_id = ?'); params.push(Number(f.category_id)); }
  if (f.kind) { where.push(`${KIND} = ?`); params.push(f.kind); }
  if (f.from) { where.push('t.date >= ?'); params.push(f.from); }
  if (f.to) { where.push('t.date <= ?'); params.push(f.to); }
  if (f.min !== undefined) { where.push('abs(t.amount) >= ?'); params.push(f.min); }
  if (f.max !== undefined) { where.push('abs(t.amount) <= ?'); params.push(f.max); }
  if (f.tag) { where.push(`(',' || t.tags || ',') like ?`); params.push(`%,${f.tag},%`); }
  if (f.pending === '1') where.push('t.pending = 1');
  if (f.excluded === '1') where.push('t.excluded = 1');
  if (f.review === '1') where.push('t.needs_review = 1');
  if (f.no_income === '1') where.push(`${KIND} <> 'income'`);
  return { where: where.join(' and '), params, f };
}

const SELECT = `t.id, t.account_id, t.date, t.amount, t.name, t.merchant, t.category_id, t.notes, t.tags, t.pending, t.is_manual, t.excluded, t.category_locked, t.needs_review, t.trip_id, t.trip_cat,
  c.name category_name, c.color category_color, c.icon category_icon, ${KIND} kind, a.name account_name, a.mask account_mask`;

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function transactionsRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const { where, params, f } = buildWhere(req);
    const order = f.sort === 'amount' ? 't.amount' : f.sort === 'merchant' ? 't.merchant collate nocase' : 't.date';
    const dir = f.dir === 'asc' ? 'asc' : 'desc';
    const items = all(db, `select ${SELECT} from ${FROM} where ${where} order by ${order} ${dir}, t.id desc limit ? offset ?`, ...params, f.limit ?? 100, f.offset ?? 0);
    const sums = get<any>(db, `select count(*) n,
        coalesce(sum(case when ${KIND}='income' and t.excluded=0 then t.amount end),0) income,
        coalesce(sum(case when ${KIND}='expense' and t.excluded=0 then -t.amount end),0) spending
      from ${FROM} where ${where}`, ...params);
    res.json({ items, total: sums.n, income: sums.income, spending: sums.spending });
  });

  r.get('/export.csv', (req, res) => {
    const { where, params } = buildWhere(req);
    const rows = all<any>(db, `select ${SELECT} from ${FROM} where ${where} order by t.date desc, t.id desc`, ...params);
    const header = ['Date', 'Merchant', 'Description', 'Amount', 'Category', 'Account', 'Notes', 'Tags'];
    const body = rows.map((t) => [t.date, t.merchant, t.name, (t.amount / 100).toFixed(2), t.category_name ?? '', t.account_name, t.notes, t.tags].map(csvCell).join(','));
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', 'attachment; filename="finance-pro-transactions.csv"');
    res.send([header.join(','), ...body].join('\n'));
  });

  r.get('/tags', (req, res) => {
    const rows = all<{ tags: string }>(db, `select distinct tags from transactions where user_id=? and tags != ''`, uid(req));
    res.json([...new Set(rows.flatMap((x) => x.tags.split(',')).filter(Boolean))].sort());
  });

  const tagStr = z.string().max(200).transform((s) => [...new Set(s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))].join(','));

  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({
      account_id: z.number().int(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amount: z.number().int().refine((n) => n !== 0, 'Amount cannot be zero'),
      name: z.string().trim().min(1).max(120), merchant: z.string().trim().max(80).optional(),
      category_id: z.number().int().nullable().optional(), notes: z.string().max(500).optional(), tags: tagStr.optional(),
      trip_id: z.number().int().nullable().optional(), trip_cat: z.string().max(30).nullable().optional(),
    }), req.body);
    if (!get(db, 'select 1 x from accounts where id=? and user_id=?', b.account_id, userId)) throw new HttpError(400, 'Unknown account');
    const merchant = b.merchant || cleanMerchant(b.name);
    let catId = b.category_id ?? null;
    if (b.category_id === undefined) catId = matchRule(loadRules(db, userId), { name: b.name, merchant })?.category_id ?? null;
    const tripId = b.trip_id && get(db, 'select 1 x from trips where id=? and user_id=?', b.trip_id, userId) ? b.trip_id : null;
    const catName = catId ? get<{ name: string }>(db, 'select name from categories where id=?', catId)?.name : null;
    const row = run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, category_locked, notes, tags, is_manual, trip_id, trip_cat) values (?,?,?,?,?,?,?,?,?,?,1,?,?)`,
      userId, b.account_id, b.date, b.amount, b.name, merchant, catId, b.category_id != null ? 1 : 0, b.notes ?? '', b.tags ?? '', tripId, tripId ? b.trip_cat ?? guessTripCat(catName) : null);
    // Manual accounts track balance from their transactions.
    const acct = get<any>(db, 'select item_id from accounts where id=?', b.account_id);
    if (acct.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', b.amount, b.account_id);
    res.status(201).json(get(db, `select ${SELECT} from ${FROM} where t.id=?`, row.id));
  });

  /** Add a transaction from the text of a screenshot (read on the device) or a pasted alert. Lands in the review inbox. */
  r.post('/capture', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ text: z.string().min(3).max(4000), taken_at: z.string().max(40).optional(), card: z.string().max(60).optional(), merchant: z.string().max(80).optional(), amount: z.union([z.number(), z.string()]).optional(), date: z.string().max(40).optional() }), req.body);
    const u = get<any>(db, 'select id, capture_account_id from users where id=?', userId);
    const out = captureTransaction(db, u, b as Record<string, unknown>, 'screenshot');
    res.status(out.duplicate ? 200 : 201).json(out);
  });

  /** A screenshot can hold many transactions (an activity list, stacked banners). File every one. */
  r.post('/capture-many', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ text: z.string().min(3).max(12000), taken_at: z.string().max(40).optional(), skip_income: z.boolean().optional() }), req.body);
    const u = get<any>(db, 'select id, capture_account_id from users where id=?', userId);
    const out = tx(db, () => captureMany(db, u, b));
    res.status(201).json(out);
  });

  /** Move money between two accounts. Recorded as a pair of transfer transactions so it never counts as spending or income. */
  r.post('/transfer', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({
      from_account_id: z.number().int(), to_account_id: z.number().int(), amount: z.number().int().positive(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().max(200).optional(),
    }), req.body);
    if (b.from_account_id === b.to_account_id) throw new HttpError(400, 'Pick two different accounts');
    const from = get<any>(db, 'select * from accounts where id=? and user_id=?', b.from_account_id, userId);
    const to = get<any>(db, 'select * from accounts where id=? and user_id=?', b.to_account_id, userId);
    if (!from || !to) throw new HttpError(400, 'Unknown account');
    const cat = get<{ id: number }>(db, `select id from categories where user_id=? and kind='transfer' order by sort, id limit 1`, userId)?.id ?? null;
    tx(db, () => {
      const add = (a: any, amount: number, name: string) => {
        run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, category_locked, notes, is_manual) values (?,?,?,?,?,?,?,1,?,1)`,
          userId, a.id, b.date, amount, name, 'Transfer', cat, b.note ?? '');
        if (a.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', amount, a.id);
      };
      add(from, -b.amount, `Transfer to ${to.name}`);
      add(to, b.amount, `Transfer from ${from.name}`);
    });
    res.status(201).json({ ok: true });
  });

  r.post('/bulk', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({
      ids: z.array(z.number().int()).min(1).max(1000),
      action: z.enum(['category', 'delete', 'exclude', 'include', 'confirm']),
      category_id: z.number().int().nullable().optional(),
    }), req.body);
    const ph = b.ids.map(() => '?').join(',');
    let n = 0;
    tx(db, () => {
      if (b.action === 'confirm') n = run(db, `update transactions set needs_review=0 where user_id=? and id in (${ph})`, userId, ...b.ids).changes;
      else if (b.action === 'category') n = run(db, `update transactions set category_id=?, category_locked=1, needs_review=0 where user_id=? and id in (${ph})`, b.category_id ?? null, userId, ...b.ids).changes;
      else if (b.action === 'delete') n = run(db, `delete from transactions where user_id=? and id in (${ph})`, userId, ...b.ids).changes;
      else n = run(db, `update transactions set excluded=? where user_id=? and id in (${ph})`, b.action === 'exclude' ? 1 : 0, userId, ...b.ids).changes;
    });
    res.json({ changed: n });
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), tid = id(req.params.id);
    const t = get<any>(db, 'select * from transactions where id=? and user_id=?', tid, userId);
    if (!t) throw new HttpError(404, 'Transaction not found');
    const b = parse(z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), amount: z.number().int().optional(),
      name: z.string().trim().min(1).max(120).optional(), merchant: z.string().trim().min(1).max(80).optional(),
      category_id: z.number().int().nullable().optional(), notes: z.string().max(500).optional(), tags: tagStr.optional(),
      trip_id: z.number().int().nullable().optional(), trip_cat: z.string().max(30).nullable().optional(),
      excluded: z.boolean().optional(), needs_review: z.boolean().optional(), apply_to_similar: z.boolean().optional(), create_rule: z.boolean().optional(),
    }), req.body);
    if (!t.is_manual && (b.amount !== undefined || b.date !== undefined)) throw new HttpError(400, 'Amount and date of bank transactions are managed by your bank');
    tx(db, () => {
      const catChanged = b.category_id !== undefined;
      const merchChanged = b.merchant !== undefined && b.merchant !== t.merchant;
      run(db, `update transactions set date=?, amount=?, name=?, merchant=?, category_id=?, category_locked=?, notes=?, tags=?, excluded=?, needs_review=? where id=?`,
        b.date ?? t.date, b.amount ?? t.amount, b.name ?? t.name, b.merchant ?? t.merchant,
        catChanged ? b.category_id : t.category_id, catChanged || merchChanged ? 1 : t.category_locked,
        b.notes ?? t.notes, b.tags ?? t.tags, b.excluded === undefined ? t.excluded : b.excluded,
        b.needs_review === undefined ? (catChanged ? 0 : t.needs_review) : b.needs_review, tid);
      if (b.trip_id !== undefined) {
        const ok = b.trip_id === null || get(db, 'select 1 x from trips where id=? and user_id=?', b.trip_id, userId);
        if (!ok) throw new HttpError(400, 'Unknown trip');
        run(db, 'update transactions set trip_id=?, trip_cat=? where id=?', b.trip_id, b.trip_id === null ? null : b.trip_cat ?? t.trip_cat ?? 'Other', tid);
      } else if (b.trip_cat !== undefined && t.trip_id) run(db, 'update transactions set trip_cat=? where id=?', b.trip_cat, tid);
      if (t.is_manual && b.amount !== undefined && b.amount !== t.amount) {
        const a = get<any>(db, 'select item_id from accounts where id=?', t.account_id);
        if (a.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', b.amount - t.amount, t.account_id);
      }
      const merchant = b.merchant ?? t.merchant;
      if (catChanged && b.apply_to_similar) {
        run(db, 'update transactions set category_id=?, category_locked=1 where user_id=? and merchant=? and id != ?', b.category_id, userId, merchant, tid);
      }
      if (catChanged && b.create_rule && b.category_id != null) {
        const exists = get(db, `select 1 x from rules where user_id=? and field='merchant' and op='equals' and lower(pattern)=lower(?)`, userId, merchant);
        if (!exists) run(db, `insert into rules (user_id, field, op, pattern, category_id) values (?,?,?,?,?)`, userId, 'merchant', 'equals', merchant, b.category_id);
      }
    });
    res.json(get(db, `select ${SELECT} from ${FROM} where t.id=?`, tid));
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), tid = id(req.params.id);
    const t = get<any>(db, 'select t.*, a.item_id from transactions t join accounts a on a.id=t.account_id where t.id=? and t.user_id=?', tid, userId);
    if (!t) throw new HttpError(404, 'Transaction not found');
    tx(db, () => {
      run(db, 'delete from transactions where id=?', tid);
      if (t.is_manual && t.item_id == null) run(db, 'update accounts set balance = balance - ? where id=?', t.amount, t.account_id);
    });
    res.json({ ok: true });
  });

  // CSV import: the browser parses the file and sends rows. Duplicates (same account, date, amount, description) are skipped.
  r.post('/import', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({
      account_id: z.number().int(),
      rows: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(1).max(160), amount: z.number().int(), category: z.string().optional() })).min(1).max(5000),
    }), req.body);
    const acct = get<any>(db, 'select * from accounts where id=? and user_id=?', b.account_id, userId);
    if (!acct) throw new HttpError(400, 'Unknown account');
    const rules = loadRules(db, userId);
    const cats = new Map(all<{ id: number; name: string }>(db, 'select id, name from categories where user_id=?', userId).map((c) => [c.name.toLowerCase(), c.id]));
    let imported = 0, skipped = 0, delta = 0;
    tx(db, () => {
      for (const row of b.rows) {
        if (row.amount === 0) { skipped++; continue; }
        const dup = get(db, 'select 1 x from transactions where account_id=? and date=? and amount=? and name=?', b.account_id, row.date, row.amount, row.name);
        if (dup) { skipped++; continue; }
        const merchant = cleanMerchant(row.name);
        const catId = (row.category && cats.get(row.category.toLowerCase())) || matchRule(rules, { name: row.name, merchant })?.category_id || null;
        run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, is_manual) values (?,?,?,?,?,?,?,1)`, userId, b.account_id, row.date, row.amount, row.name, merchant, catId);
        imported++; delta += row.amount;
      }
      if (acct.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', delta, b.account_id);
    });
    res.json({ imported, skipped });
  });

  return r;
}
