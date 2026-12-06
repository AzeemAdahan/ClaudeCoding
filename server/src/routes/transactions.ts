import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, addDays, addMonths, diffDays, id, monthEnd, monthStart, parse, parseDate, today } from '../util.js';
import { KIND, TX_FROM, TX_OK } from '../sql.js';
import { advance } from '../recurring.js';
import { guessTripCat } from '../trips.js';
import { captureMany, captureTransaction } from './capture.js';
import { cleanMerchant } from '../categories.js';
import { makeCategorizer } from '../recognize.js';
import { forgetExpenseFor, rescaleExpense } from '../split.js';
import { trashTransactions, restoreTransactions } from '../trash.js';
import { startSeries, type Frequency } from '../recurring.js';
import type { Ctx } from '../sync.js';

const FROM = `transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id`;

const filterSchema = z.object({
  q: z.string().optional(), id: z.coerce.number().int().optional(), account_id: z.coerce.number().int().optional(), category_id: z.string().optional(),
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
  if (f.id) { where.push('t.id = ?'); params.push(f.id); }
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

const SELECT = `t.id, t.account_id, t.date, t.amount, t.name, t.merchant, t.category_id, t.notes, t.tags, t.pending, t.is_manual, t.excluded, t.category_locked, t.needs_review, t.trip_id, t.trip_cat, t.cat_source,
  (select count(*) from receipts rc where rc.tx_id = t.id) receipts, (select count(*) from trip_expenses te where te.tx_id = t.id) split,
  c.name category_name, c.color category_color, c.icon category_icon, ${KIND} kind, a.name account_name, a.mask account_mask,
  t.recurring_id, (select frequency from recurring rr where rr.id = t.recurring_id) repeat_freq, (select status from recurring rr where rr.id = t.recurring_id) repeat_status`;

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

  /** One month at a glance: spending per day and per category, the weekday pattern, and bills still to come. */
  r.get('/calendar', (req, res) => {
    const userId = uid(req);
    const now = today();
    const month = String(req.query.month ?? now.slice(0, 7));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'month must look like 2026-12');
    const from = `${month}-01`, to = monthEnd(from);
    const prevFrom = monthStart(addMonths(from, -1, 1)), prevTo = monthEnd(prevFrom);
    const incomeOn = req.query.income === '1';

    const days = all<any>(db, `select t.date, coalesce(sum(case when ${KIND}='expense' then -t.amount end),0) spent,
        coalesce(sum(case when ${KIND}='income' then t.amount end),0) income, sum(case when ${KIND}<>'transfer' then 1 else 0 end) count
      from ${TX_FROM} where ${TX_OK} and t.date between ? and ? group by t.date order by t.date`, userId, from, to)
      .map((d) => ({ date: d.date, spent: d.spent, income: incomeOn ? d.income : 0, count: d.count }));

    const categories = all<any>(db, `select c.id category_id, coalesce(c.name,'Uncategorized') name, coalesce(c.color,'#8b95a7') color, coalesce(c.icon,'circle-help') icon,
        sum(-t.amount) amount, count(*) count from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ? group by c.id order by amount desc`, userId, from, to)
      .filter((c) => c.amount > 0);
    const catTotal = categories.reduce((n, c) => n + c.amount, 0);
    categories.forEach((c) => { c.pct = catTotal ? c.amount / catTotal : 0; });
    // Per category per day, so the calendar can show one category at a time.
    const byCat: Record<string, Record<string, number>> = {};
    for (const r of all<{ cid: number | null; date: string; amount: number }>(db, `select c.id cid, t.date, sum(-t.amount) amount from ${TX_FROM}
        where ${TX_OK} and ${KIND}='expense' and t.date between ? and ? group by c.id, t.date`, userId, from, to)) {
      if (r.amount <= 0) continue;
      (byCat[String(r.cid ?? 'none')] ??= {})[r.date] = r.amount;
    }

    const spent = days.reduce((n, d) => n + d.spent, 0);
    const income = days.reduce((n, d) => n + d.income, 0);
    const prev = get<any>(db, `select coalesce(sum(-t.amount),0) spent from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ?`, userId, prevFrom, prevTo);

    // Weekday pattern: average spend on each weekday, over the weekdays that have already happened this month.
    const through = now < from ? from : now > to ? to : now;
    const dow = (iso: string) => (parseDate(iso).getDay() + 6) % 7; // Monday first
    const sums = Array(7).fill(0), seen = Array(7).fill(0);
    for (let d = from; d <= through; d = addDays(d, 1)) seen[dow(d)]++;
    for (const d of days) if (d.date <= through) sums[dow(d.date)] += d.spent;
    const weekdays = sums.map((total, i) => ({ dow: i, total, avg: seen[i] ? Math.round(total / seen[i]) : 0 }));

    const elapsed = now < from ? 0 : now > to ? parseDate(to).getDate() : parseDate(now).getDate();
    const top = days.length ? days.reduce((a, b) => (b.spent > a.spent ? b : a)) : null;
    const biggest = get<any>(db, `select t.merchant, -t.amount amount, t.date from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ? order by t.amount asc limit 1`, userId, from, to);

    // Bills still to come, so empty future days are not mistaken for free ones.
    const bills: { date: string; name: string; amount: number; kind: string; recurring_id: number }[] = [];
    for (const it of all<any>(db, `select id, name, kind, amount, frequency, next_due from recurring where user_id=? and status='active'`, userId)) {
      let d = it.next_due as string, guard = 0;
      while (d <= to && guard++ < 80) {
        if (d >= from && d >= now) bills.push({ date: d, name: it.name, amount: it.amount, kind: it.kind, recurring_id: it.id });
        d = advance(d, it.frequency);
      }
    }
    bills.sort((a, b) => a.date.localeCompare(b.date));

    res.json({
      month, from, to, today: now, spent, income, count: days.reduce((n, d) => n + d.count, 0), prev_spent: prev.spent,
      avg_day: elapsed ? Math.round(spent / elapsed) : 0, days_elapsed: elapsed, biggest_day: top && top.spent > 0 ? { date: top.date, spent: top.spent } : null, biggest, days, categories, by_category: byCat, weekdays,
      bills: bills.filter((b) => (incomeOn ? true : b.kind !== 'income')),
      notes: all(db, 'select date, note from day_notes where user_id=? and date between ? and ? order by date', userId, from, to),
    });
  });

  /** A week in plain numbers. offset 0 is this week so far, -1 is the last full week. */
  r.get('/recap', (req, res) => {
    const userId = uid(req);
    const now = today();
    const offset = Math.max(-12, Math.min(0, Math.trunc(Number(req.query.offset) || 0)));
    const dow = (iso: string) => (parseDate(iso).getDay() + 6) % 7;
    const start = addDays(addDays(now, -dow(now)), offset * 7), end = addDays(start, 6);
    const through = now < end ? now : end;
    const elapsed = Math.max(1, diffDays(through, start) + 1);
    const prevStart = addDays(start, -7), prevEnd = addDays(start, -1), prevThrough = addDays(prevStart, elapsed - 1);
    const spendIn = (a: string, b: string) => get<any>(db, `select coalesce(sum(-t.amount),0) v, count(*) n from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ?`, userId, a, b);
    const cur = spendIn(start, through);
    const days = all<any>(db, `select t.date, sum(-t.amount) spent from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ? group by t.date`, userId, start, end);
    const byDay = new Map(days.map((d) => [d.date, d.spent as number]));
    const week = Array.from({ length: 7 }, (_, i) => { const date = addDays(start, i); return { date, spent: date > through ? 0 : byDay.get(date) ?? 0, future: date > through }; });
    const catQ = `select coalesce(c.name,'Uncategorized') name, coalesce(c.color,'#8b95a7') color, coalesce(c.icon,'circle-help') icon, sum(-t.amount) amount from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ? group by c.id`;
    const prevCats = new Map(all<any>(db, catQ, userId, prevStart, prevThrough).map((c) => [c.name, c.amount as number]));
    const top = all<any>(db, `${catQ} order by amount desc limit 3`, userId, start, through).filter((c) => c.amount > 0).map((c) => ({ ...c, prev: prevCats.get(c.name) ?? 0 }));
    const biggest = get<any>(db, `select t.merchant, -t.amount amount, t.date from ${TX_FROM} where ${TX_OK} and ${KIND}='expense' and t.date between ? and ? order by t.amount asc limit 1`, userId, start, through);
    const busiest = week.filter((d) => !d.future).reduce<{ date: string; spent: number } | null>((a, b) => (!a || b.spent > a.spent ? b : a), null);
    res.json({
      offset, start, end, through, elapsed, spent: cur.v, count: cur.n,
      prev_spent: spendIn(prevStart, prevThrough).v, prev_total: spendIn(prevStart, prevEnd).v,
      projected: offset === 0 && elapsed < 7 && cur.v > 0 ? Math.round((cur.v / elapsed) * 7) : null,
      free_days: week.filter((d) => !d.future && d.spent === 0).length,
      week, top, biggest: biggest ?? null, busiest: busiest && busiest.spent > 0 ? busiest : null,
    });
  });

  r.get('/export.csv', (req, res) => {
    const { where, params } = buildWhere(req);
    const rows = all<any>(db, `select ${SELECT}, (select name from trips where id=t.trip_id) trip_name from ${FROM} where ${where} order by t.date desc, t.id desc`, ...params);
    const header = ['Date', 'Merchant', 'Description', 'Amount', 'Category', 'Account', 'Type', 'Trip', 'Notes', 'Tags'];
    const body = rows.map((t) => [t.date, t.merchant, t.name, (t.amount / 100).toFixed(2), t.category_name ?? '', t.account_name, t.kind, t.trip_name ?? '', t.notes, t.tags].map(csvCell).join(','));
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
      repeat: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']).optional(),
    }), req.body);
    if (!get(db, 'select 1 x from accounts where id=? and user_id=?', b.account_id, userId)) throw new HttpError(400, 'Unknown account');
    const merchant = b.merchant || cleanMerchant(b.name);
    let catId = b.category_id ?? null;
    let source: string | null = b.category_id != null ? 'you' : null;
    if (b.category_id === undefined) { const sug = makeCategorizer(db, userId)({ name: b.name, merchant, amount: b.amount }); catId = sug.category_id; source = sug.source; }
    const tripId = b.trip_id && get(db, 'select 1 x from trips where id=? and user_id=?', b.trip_id, userId) ? b.trip_id : null;
    const catName = catId ? get<{ name: string }>(db, 'select name from categories where id=?', catId)?.name : null;
    const row = run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, cat_source, category_locked, notes, tags, is_manual, trip_id, trip_cat) values (?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
      userId, b.account_id, b.date, b.amount, b.name, merchant, catId, source, b.category_id != null ? 1 : 0, b.notes ?? '', b.tags ?? '', tripId, tripId ? b.trip_cat ?? guessTripCat(catName) : null);
    // Manual accounts track balance from their transactions.
    const acct = get<any>(db, 'select item_id from accounts where id=?', b.account_id);
    if (acct.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', b.amount, b.account_id);
    if (b.repeat) startSeries(db, userId, get<any>(db, 'select * from transactions where id=?', row.id), b.repeat);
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
    let n = 0, also = 0, undo: string | null = null;
    tx(db, () => {
      if (b.action === 'confirm') n = run(db, `update transactions set needs_review=0, category_locked=case when category_id is not null then 1 else category_locked end, cat_source=case when category_id is not null then 'you' else cat_source end where user_id=? and id in (${ph})`, userId, ...b.ids).changes;
      else if (b.action === 'category') {
        n = run(db, `update transactions set category_id=?, cat_source='you', category_locked=1, needs_review=0 where user_id=? and id in (${ph})`, b.category_id ?? null, userId, ...b.ids).changes;
        if (b.category_id != null) {
          for (const m of all<{ merchant: string }>(db, `select distinct merchant from transactions where user_id=? and id in (${ph})`, userId, ...b.ids)) {
            also += run(db, `update transactions set category_id=?, cat_source='learned' where user_id=? and merchant = ? collate nocase and needs_review=1 and category_locked=0`, b.category_id, userId, m.merchant).changes;
          }
        }
      }
      else if (b.action === 'delete') { const t = trashTransactions(db, userId, b.ids); n = t.removed; undo = t.token; }
      else n = run(db, `update transactions set excluded=? where user_id=? and id in (${ph})`, b.action === 'exclude' ? 1 : 0, userId, ...b.ids).changes;
    });
    res.json({ changed: n, also_updated: also, undo });
  });

  /** Bring back what the last delete removed (kept for ten minutes). */
  r.post('/undo-delete', (req, res) => {
    const b = parse(z.object({ token: z.string().min(8).max(64) }), req.body);
    const n = tx(db, () => restoreTransactions(db, uid(req), b.token));
    if (!n) throw new HttpError(410, 'Too late to undo that');
    res.json({ restored: n });
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), tid = id(req.params.id);
    const t = get<any>(db, 'select * from transactions where id=? and user_id=?', tid, userId);
    if (!t) throw new HttpError(404, 'Transaction not found');
    const b = parse(z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), amount: z.number().int().refine((n) => n !== 0, 'Amount cannot be zero').optional(), account_id: z.number().int().optional(),
      name: z.string().trim().min(1).max(120).optional(), merchant: z.string().trim().min(1).max(80).optional(),
      category_id: z.number().int().nullable().optional(), notes: z.string().max(500).optional(), tags: tagStr.optional(),
      trip_id: z.number().int().nullable().optional(), trip_cat: z.string().max(30).nullable().optional(),
      excluded: z.boolean().optional(), needs_review: z.boolean().optional(), apply_to_similar: z.boolean().optional(), create_rule: z.boolean().optional(),
      scope: z.enum(['this', 'previous', 'future', 'all']).optional(),
    }), req.body);
    if (!t.is_manual && (b.amount !== undefined || b.date !== undefined || b.account_id !== undefined)) throw new HttpError(400, 'Amount, date and account of bank transactions are managed by your bank');
    if (b.account_id !== undefined && b.account_id !== t.account_id && !get(db, 'select 1 x from accounts where id=? and user_id=?', b.account_id, userId)) throw new HttpError(400, 'Unknown account');
    /** Apply one set of changes to one transaction. Returns how many review-inbox look-alikes followed a category change. */
    const applyOne = (t: any, b: any, tid: number): number => {
      let also = 0;
      const catChanged = b.category_id !== undefined;
      const merchChanged = b.merchant !== undefined && b.merchant !== t.merchant;
      run(db, `update transactions set account_id=?, date=?, amount=?, name=?, merchant=?, category_id=?, cat_source=?, category_locked=?, notes=?, tags=?, excluded=?, needs_review=? where id=?`,
        b.account_id ?? t.account_id, b.date ?? t.date, b.amount ?? t.amount, b.name ?? t.name, b.merchant ?? t.merchant,
        catChanged ? b.category_id : t.category_id, catChanged ? 'you' : t.cat_source, catChanged || merchChanged ? 1 : t.category_locked,
        b.notes ?? t.notes, b.tags ?? t.tags, b.excluded === undefined ? t.excluded : b.excluded,
        b.needs_review === undefined ? (catChanged ? 0 : t.needs_review) : b.needs_review, tid);
      if (b.trip_id !== undefined && b.trip_id !== t.trip_id) forgetExpenseFor(db, [tid]);
      if (b.trip_id !== undefined) {
        const ok = b.trip_id === null || get(db, 'select 1 x from trips where id=? and user_id=?', b.trip_id, userId);
        if (!ok) throw new HttpError(400, 'Unknown trip');
        run(db, 'update transactions set trip_id=?, trip_cat=? where id=?', b.trip_id, b.trip_id === null ? null : b.trip_cat ?? t.trip_cat ?? 'Other', tid);
      } else if (b.trip_cat !== undefined && t.trip_id) run(db, 'update transactions set trip_cat=? where id=?', b.trip_cat, tid);
      // Keep manual account balances true: take the old amount off the old account, put the new amount on the new one.
      const amount = b.amount ?? t.amount, acctId = b.account_id ?? t.account_id;
      if (t.is_manual && (amount !== t.amount || acctId !== t.account_id)) {
        const was = get<any>(db, 'select item_id from accounts where id=?', t.account_id), now = get<any>(db, 'select item_id from accounts where id=?', acctId);
        if (was.item_id == null) run(db, 'update accounts set balance = balance - ? where id=?', t.amount, t.account_id);
        if (now.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', amount, acctId);
      }
      // A split expense keeps its own copy of the date and name, and only makes sense as money out.
      if (t.amount < 0 && amount > 0) forgetExpenseFor(db, [tid]);
      else {
        if (amount !== t.amount) rescaleExpense(db, tid, Math.abs(amount));
        if (b.date !== undefined || b.merchant !== undefined) run(db, 'update trip_expenses set date=?, merchant=? where tx_id=?', b.date ?? t.date, b.merchant ?? t.merchant, tid);
      }
      const merchant = b.merchant ?? t.merchant;
      // Learning: the same merchant waiting in the review inbox follows your choice.
      if (catChanged && b.category_id != null) {
        also = run(db, `update transactions set category_id=?, cat_source='learned' where user_id=? and merchant = ? collate nocase and needs_review=1 and category_locked=0 and id != ?`, b.category_id, userId, merchant, tid).changes;
      }
      if (catChanged && b.apply_to_similar) {
        run(db, 'update transactions set category_id=?, category_locked=1 where user_id=? and merchant=? and id != ?', b.category_id, userId, merchant, tid);
      }
      if (catChanged && b.create_rule && b.category_id != null) {
        const exists = get(db, `select 1 x from rules where user_id=? and field='merchant' and op='equals' and lower(pattern)=lower(?)`, userId, merchant);
        if (!exists) run(db, `insert into rules (user_id, field, op, pattern, category_id) values (?,?,?,?,?)`, userId, 'merchant', 'equals', merchant, b.category_id);
      }
      return also;
    };
    let also = 0;
    tx(db, () => {
      also = applyOne(t, b, tid);
      if ((b.scope ?? 'this') !== 'this' && t.recurring_id) {
        const series = all<any>(db, 'select * from transactions where user_id=? and recurring_id=? and id != ? order by date', userId, t.recurring_id, tid);
        const hit = series.filter((o) => b.scope === 'all' || (b.scope === 'previous' ? o.date < t.date : o.date > t.date));
        // Only what you actually changed travels to the others, so a different amount last spring stays different unless you changed the amount.
        const diff: Record<string, unknown> = {};
        const bb = b as Record<string, any>;
        for (const k of ['merchant', 'name', 'category_id', 'notes', 'tags', 'amount', 'account_id', 'excluded']) if (bb[k] !== undefined && (k === 'excluded' ? Number(bb[k]) !== t[k] : bb[k] !== t[k])) diff[k] = bb[k];
        for (const o of hit) {
          const bo = { ...diff } as Record<string, unknown>;
          if (!o.is_manual) { delete bo.amount; delete bo.account_id; }
          if (Object.keys(bo).length) applyOne(o, bo, o.id);
        }
        // Future ones come from the series itself, so it learns the change too.
        if (b.scope !== 'previous') {
          const rc = get<any>(db, 'select * from recurring where id=? and user_id=?', t.recurring_id, userId);
          if (rc) {
            const amt = (diff.amount as number | undefined) ?? rc.amount;
            const later = series.some((o) => o.date > t.date);
            run(db, 'update recurring set name=?, amount=?, prev_amount=?, category_id=?, account_id=? where id=?',
              (diff.merchant as string | undefined) ?? rc.name, amt, amt !== rc.amount ? rc.amount : rc.prev_amount,
              diff.category_id === undefined ? rc.category_id : (diff.category_id as number | null), (diff.account_id as number | undefined) ?? rc.account_id, rc.id);
            // Moved the latest one to another day? Later ones follow from there.
            if (b.date !== undefined && b.date !== t.date && !later) run(db, 'update recurring set next_due=?, last_paid=? where id=?', advance(b.date, rc.frequency as Frequency), b.date, rc.id);
          }
        }
      }
    });
    res.json({ ...get<any>(db, `select ${SELECT} from ${FROM} where t.id=?`, tid), also_updated: also });
  });

  /** How a transaction repeats, and how many others sit on each side of it. Feeds the "which ones?" question. */
  r.get('/:id/series', (req, res) => {
    const userId = uid(req), tid = id(req.params.id);
    const t = get<any>(db, 'select id, date, recurring_id from transactions where id=? and user_id=?', tid, userId);
    if (!t) throw new HttpError(404, 'Transaction not found');
    const rc = t.recurring_id ? get<any>(db, 'select id, frequency, status, next_due from recurring where id=? and user_id=?', t.recurring_id, userId) : null;
    if (!rc) return res.json({ repeats: false });
    const n = (cond: string) => get<{ n: number }>(db, `select count(*) n from transactions where user_id=? and recurring_id=? and id != ? and ${cond}`, userId, rc.id, tid, ...(cond.includes('?') ? [t.date] : []))?.n ?? 0;
    res.json({ repeats: true, recurring_id: rc.id, frequency: rc.frequency, status: rc.status, next_due: rc.next_due, before: n('date < ?'), after: n('date > ?'), same_day: n('date = ?') });
  });

  /** Make a transaction repeat (or stop it repeating). Later ones are added for you on their due date. */
  r.put('/:id/repeat', (req, res) => {
    const userId = uid(req), tid = id(req.params.id);
    const t = get<any>(db, 'select * from transactions where id=? and user_id=?', tid, userId);
    if (!t) throw new HttpError(404, 'Transaction not found');
    const b = parse(z.object({ frequency: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']).nullable() }), req.body);
    if (b.frequency === null) {
      if (t.recurring_id) run(db, `update recurring set status='cancelled' where id=? and user_id=?`, t.recurring_id, userId);
      return res.json({ ok: true, stopped: true });
    }
    const out = startSeries(db, userId, t, b.frequency);
    res.json({ ok: true, ...out });
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), tid = id(req.params.id);
    if (!get(db, 'select 1 x from transactions where id=? and user_id=?', tid, userId)) throw new HttpError(404, 'Transaction not found');
    const { token } = tx(db, () => trashTransactions(db, userId, [tid]));
    res.json({ ok: true, undo: token });
  });

  /** What would Finance Pro pick for this merchant? Used while typing a new expense. */
  r.get('/suggest', (req, res) => {
    const userId = uid(req);
    const q = parse(z.object({ merchant: z.string().trim().min(1).max(120), amount: z.coerce.number().optional() }), req.query);
    const sug = makeCategorizer(db, userId)({ name: q.merchant, merchant: q.merchant, amount: q.amount ?? -1 });
    const c = sug.category_id ? get<any>(db, 'select id, name, color, icon from categories where id=?', sug.category_id) : null;
    res.json({ category_id: sug.category_id, source: sug.source, category: c });
  });

  /** Sort everything that has no category yet, using your rules, your past choices and the built in word list. */
  r.post('/auto-categorize', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ include_other: z.boolean().optional() }), req.body ?? {});
    const cat = makeCategorizer(db, userId);
    const other = b.include_other ? get<{ id: number }>(db, `select id from categories where user_id=? and lower(name)='other'`, userId)?.id : undefined;
    const rows = all<{ id: number; name: string; merchant: string; amount: number; category_id: number | null }>(db,
      `select id, name, merchant, amount, category_id from transactions where user_id=? and category_locked=0 and (category_id is null${other ? ' or category_id = ?' : ''})`, ...(other ? [userId, other] : [userId]));
    let changed = 0;
    tx(db, () => {
      for (const t of rows) {
        const s = cat(t);
        if (s.category_id && s.category_id !== t.category_id) { run(db, 'update transactions set category_id=?, cat_source=? where id=?', s.category_id, s.source, t.id); changed++; }
      }
    });
    res.json({ checked: rows.length, changed });
  });

  /**
   * CSV import. The browser parses the file and maps columns, then sends clean rows.
   * Rows already in Finance Pro (same account, date, amount and description) are skipped, but two identical rows
   * inside the file are both kept, since two coffees on one day are real.
   */
  r.post('/import', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({
      account_id: z.number().int().nullable().optional(),
      create_accounts: z.boolean().optional(), create_categories: z.boolean().optional(), skip_income: z.boolean().optional(),
      rows: z.array(z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(1).max(160), amount: z.number().int(),
        category: z.string().max(60).optional(), account: z.string().max(80).optional(), notes: z.string().max(500).optional(), tags: z.string().max(200).optional(),
      })).min(1).max(20000),
    }), req.body);
    const accounts = all<any>(db, 'select * from accounts where user_id=?', userId);
    const byName = new Map<string, any>(accounts.map((a) => [a.name.toLowerCase(), a]));
    const fallback = b.account_id ? accounts.find((a) => a.id === b.account_id) : undefined;
    if (b.account_id && !fallback) throw new HttpError(400, 'Unknown account');
    const cats = new Map(all<{ id: number; name: string; kind: string }>(db, 'select id, name, kind from categories where user_id=?', userId).map((c) => [c.name.toLowerCase(), c]));
    const categorize = makeCategorizer(db, userId);
    const res2 = { imported: 0, duplicates: 0, skipped: 0, skipped_income: 0, categories_created: 0, accounts_created: 0, categorized: 0, needs_account: 0 };
    const palette = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2', '#ec4647', '#2aa7c9'];
    const delta = new Map<number, number>();
    const seen = new Map<string, number>(), existing = new Map<string, number>();
    tx(db, () => {
      for (const row of b.rows) {
        if (row.amount === 0) { res2.skipped++; continue; }
        let acct = row.account ? byName.get(row.account.toLowerCase()) : undefined;
        if (!acct && row.account && b.create_accounts) {
          const type = /credit|card|visa|master|amex|american express|discover|sapphire|freedom/i.test(row.account) ? 'credit' : /saving/i.test(row.account) ? 'savings' : 'checking';
          const made = run(db, `insert into accounts (user_id, name, institution, type, balance, is_manual, sort) values (?,?,?,?,0,1,(select coalesce(max(sort),0)+1 from accounts where user_id=?))`, userId, row.account, 'Imported', type, userId);
          acct = get<any>(db, 'select * from accounts where id=?', made.id); byName.set(row.account.toLowerCase(), acct); res2.accounts_created++;
        }
        acct ??= fallback;
        if (!acct) { res2.needs_account++; res2.skipped++; continue; }

        const key = `${acct.id}|${row.date}|${row.amount}|${row.name}`;
        const nth = (seen.get(key) ?? 0) + 1; seen.set(key, nth);
        // How many of these were already in Finance Pro before this import started.
        let before = existing.get(key);
        if (before === undefined) { before = get<{ n: number }>(db, 'select count(*) n from transactions where account_id=? and date=? and amount=? and name=?', acct.id, row.date, row.amount, row.name)?.n ?? 0; existing.set(key, before); }
        if (nth <= before) { res2.duplicates++; continue; }

        const merchant = cleanMerchant(row.name);
        let cat = row.category ? cats.get(row.category.toLowerCase()) : undefined;
        if (!cat && row.category && b.create_categories) {
          const kind = row.amount > 0 && acct.type !== 'credit' ? 'income' : 'expense';
          const made = run(db, 'insert into categories (user_id, name, kind, color, icon, sort) values (?,?,?,?,?,(select coalesce(max(sort),0)+1 from categories where user_id=?))', userId, row.category.slice(0, 40), kind, palette[cats.size % palette.length], 'tag', userId);
          cat = { id: made.id, name: row.category, kind }; cats.set(row.category.toLowerCase(), cat); res2.categories_created++;
        }
        let catId: number | null = cat?.id ?? null, source: string | null = cat ? 'you' : null;
        if (!catId) { const sug = categorize({ name: row.name, merchant, amount: row.amount }); catId = sug.category_id; source = sug.source; if (catId) res2.categorized++; }
        const catKind = catId ? [...cats.values()].find((c) => c.id === catId)?.kind : undefined;
        if (b.skip_income && row.amount > 0 && acct.type !== 'credit' && (catKind === 'income' || (!catKind && !catId))) { res2.skipped_income++; continue; }

        run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, cat_source, category_locked, notes, tags, is_manual) values (?,?,?,?,?,?,?,?,?,?,?,1)`,
          userId, acct.id, row.date, row.amount, row.name, merchant, catId, source, cat ? 1 : 0, row.notes ?? '', (row.tags ?? '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean).join(','));
        res2.imported++;
        if (acct.item_id == null) delta.set(acct.id, (delta.get(acct.id) ?? 0) + row.amount);
      }
      for (const [aid, d] of delta) run(db, 'update accounts set balance = balance + ? where id=?', d, aid);
    });
    res.json(res2);
  });

  return r;
}
