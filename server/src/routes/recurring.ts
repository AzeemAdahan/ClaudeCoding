import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse, today } from '../util.js';
import { advance, detectRecurring, linkSeries, postDueRecurring, monthlyEquivalent, nextOnOrAfter, recurringTotals, refreshRecurring, upcoming, type Frequency } from '../recurring.js';
import { cleanMerchant, merchantKey } from '../categories.js';
import type { Ctx } from '../sync.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const freq = z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']);

export function recurringRouter({ db }: Ctx) {
  const r = Router();

  const decorate = (x: any) => ({
    ...x,
    monthly: monthlyEquivalent(x.amount, x.frequency),
    yearly: monthlyEquivalent(x.amount, x.frequency) * 12,
    // Change in magnitude: positive means the charge (or pay) got bigger.
    price_change: x.prev_amount && x.prev_amount !== x.amount ? Math.abs(x.amount) - Math.abs(x.prev_amount) : null,
  });

  r.get('/', (req, res) => {
    const rows = all<any>(db, `select r.*, c.name category_name, c.color category_color, a.name account_name
      from recurring r left join categories c on c.id=r.category_id left join accounts a on a.id=r.account_id
      where r.user_id=? and r.status != 'dismissed' order by r.status='active' desc, r.next_due`, uid(req));
    res.json({ items: rows.map(decorate), totals: recurringTotals(db, uid(req)) });
  });

  r.get('/upcoming', (req, res) => {
    const days = Math.min(120, Math.max(1, Number(req.query.days) || 30));
    res.json(upcoming(db, uid(req), days));
  });

  const body = z.object({
    name: z.string().trim().min(1).max(80), kind: z.enum(['bill', 'subscription', 'income']), amount: z.number().int().refine((n) => n !== 0),
    frequency: freq, next_due: date, category_id: z.number().int().nullable().optional(), account_id: z.number().int().nullable().optional(),
    url: z.string().max(200).nullable().optional(), notes: z.string().max(300).optional(), status: z.enum(['active', 'paused', 'cancelled']).optional(),
    auto_post: z.boolean().optional(),
  });

  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(body, req.body);
    const amount = b.kind === 'income' ? Math.abs(b.amount) : -Math.abs(b.amount);
    const row = run(db, `insert into recurring (user_id, name, kind, amount, frequency, next_due, category_id, account_id, match_pattern, url, notes) values (?,?,?,?,?,?,?,?,?,?,?)`,
      userId, b.name, b.kind, amount, b.frequency, b.next_due, b.category_id ?? null, b.account_id ?? null, merchantKey(b.name) || null, b.url ?? null, b.notes ?? '');
    refreshRecurring(db, userId);
    res.status(201).json(decorate(get(db, 'select * from recurring where id=?', row.id)));
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), rid = id(req.params.id);
    const x = get<any>(db, 'select * from recurring where id=? and user_id=?', rid, userId);
    if (!x) throw new HttpError(404, 'Not found');
    const b = parse(body.partial().extend({ status: z.enum(['active', 'paused', 'cancelled', 'dismissed']).optional() }), req.body);
    const kind = b.kind ?? x.kind;
    let amount = b.amount ?? x.amount;
    amount = kind === 'income' ? Math.abs(amount) : -Math.abs(amount);
    run(db, `update recurring set name=?, kind=?, amount=?, prev_amount=?, frequency=?, next_due=?, category_id=?, account_id=?, url=?, notes=?, status=?, auto_post=? where id=?`,
      b.name ?? x.name, kind, amount, b.amount !== undefined && amount !== x.amount ? x.amount : x.prev_amount, b.frequency ?? x.frequency, b.next_due ?? x.next_due,
      b.category_id === undefined ? x.category_id : b.category_id, b.account_id === undefined ? x.account_id : b.account_id,
      b.url === undefined ? x.url : b.url, b.notes ?? x.notes, b.status ?? x.status, b.auto_post === undefined ? x.auto_post : b.auto_post ? 1 : 0, rid);
    if (b.auto_post && !x.auto_post) {
      // Switching on "add it for me": pick a card if none is set, and tie earlier payments to the series so edits can reach them.
      const row = get<any>(db, 'select * from recurring where id=?', rid);
      if (!row.account_id) { const a = get<any>(db, `select id from accounts where user_id=? and is_hidden=0 and item_id is null and type in ('checking','credit','cash','savings') order by case type when 'checking' then 0 else 1 end, sort, id limit 1`, userId); if (a) run(db, 'update recurring set account_id=? where id=?', a.id, rid); }
      linkSeries(db, userId, rid);
    }
    res.json(decorate(get(db, 'select * from recurring where id=?', rid)));
  });

  /** Mark a bill paid (or a paycheck received). With record=true it also logs the transaction in a manual account. */
  r.post('/:id/paid', (req, res) => {
    const userId = uid(req), rid = id(req.params.id);
    const x = get<any>(db, 'select * from recurring where id=? and user_id=?', rid, userId);
    if (!x) throw new HttpError(404, 'Not found');
    const b = parse(z.object({ record: z.boolean().optional(), account_id: z.number().int().nullable().optional() }), req.body ?? {});
    const paidOn = x.next_due <= today() ? x.next_due : today();
    tx(db, () => {
      run(db, 'update recurring set last_paid=?, next_due=? where id=?', paidOn, nextOnOrAfter(advance(x.next_due, x.frequency as Frequency), x.frequency, today()), rid);
      if (b.record) {
        const acct = get<any>(db, `select * from accounts where user_id=? and id=?`, userId, b.account_id ?? x.account_id ?? -1)
          ?? get<any>(db, `select * from accounts where user_id=? and is_hidden=0 and item_id is null and type in ('checking','cash','savings') order by sort, id limit 1`, userId);
        if (acct) {
          run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, notes, is_manual, recurring_id) values (?,?,?,?,?,?,?,?,1,?)`,
            userId, acct.id, paidOn, x.amount, x.name, cleanMerchant(x.name), x.category_id, 'From your plan', rid);
          if (acct.item_id == null) run(db, 'update accounts set balance = balance + ? where id=?', x.amount, acct.id);
        }
      }
    });
    res.json(decorate(get(db, 'select * from recurring where id=?', rid)));
  });

  /** An .ics file of every bill and paycheck, repeating, for your calendar app. */
  r.get('/calendar.ics', (req, res) => {
    const rows = all<any>(db, `select * from recurring where user_id=? and status='active'`, uid(req));
    const rule: Record<string, string> = { weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2', monthly: 'FREQ=MONTHLY', quarterly: 'FREQ=MONTHLY;INTERVAL=3', yearly: 'FREQ=YEARLY' };
    const esc = (s: string) => s.replace(/[,;]/g, (c) => '\\' + c);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Finance Pro//Bills//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Finance Pro bills'];
    for (const x of rows) {
      const amt = (Math.abs(x.amount) / 100).toFixed(2);
      lines.push('BEGIN:VEVENT', `UID:ledger-${x.id}@ledger`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${x.next_due.replace(/-/g, '')}`, `RRULE:${rule[x.frequency]}`,
        `SUMMARY:${esc(`${x.kind === 'income' ? 'Paycheck' : 'Pay'}: ${x.name} ($${amt})`)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', 'attachment; filename="finance-pro-bills.ics"');
    res.send(lines.join('\r\n'));
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), rid = id(req.params.id);
    const x = get<any>(db, 'select * from recurring where id=? and user_id=?', rid, userId);
    if (!x) throw new HttpError(404, 'Not found');
    // Auto-detected items are dismissed (not deleted) so detection doesn't bring them back.
    if (x.auto_detected) run(db, `update recurring set status='dismissed' where id=?`, rid);
    else run(db, 'delete from recurring where id=?', rid);
    res.json({ ok: true });
  });

  /** Add the repeating transactions that have come due. Also runs by itself once a day. */
  r.post('/post-due', (req, res) => res.json({ posted: postDueRecurring(db, uid(req)) }));

  r.post('/detect', (req, res) => res.json({ added: detectRecurring(db, uid(req)) }));

  return r;
}
