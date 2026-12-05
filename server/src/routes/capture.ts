import express, { Router } from 'express';
import { all, get, run } from '../db.js';
import { randomToken, sha256 } from '../crypto.js';
import { HttpError, today } from '../util.js';
import { cleanMerchant, loadRules, matchRule } from '../categories.js';
import { parseAlert, toCents } from '../capture.js';
import type { Ctx } from '../sync.js';

const hits = new Map<string, number[]>();
const limited = (ip: string) => {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  return list.length > 60;
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const isoDate = (v: unknown): string => {
  const s = str(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = s ? new Date(s) : null;
  if (d && !Number.isNaN(d.getTime())) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return today();
};

export const newCaptureToken = () => 'ledger_' + randomToken(24);

/**
 * Public-facing capture endpoint for iPhone Shortcuts. Auth is a personal bearer token (not the browser session),
 * and it can only ever add transactions flagged for review.
 */
export function captureRouter({ db }: Ctx) {
  const r = Router();
  r.use(express.json({ limit: '50kb' }), express.urlencoded({ extended: true, limit: '50kb' }), express.text({ type: 'text/*', limit: '50kb' }));

  r.post('/', (req, res) => {
    if (limited(req.ip || 'x')) throw new HttpError(429, 'Slow down');
    const auth = req.get('authorization') || '';
    const token = (auth.startsWith('Bearer ') ? auth.slice(7) : '') || req.get('x-capture-key') || str(req.query.key);
    const user = token ? get<any>(db, 'select id, capture_account_id from users where capture_hash=?', sha256(token)) : undefined;
    if (!user) throw new HttpError(401, 'Bad capture key');

    const b: Record<string, unknown> = typeof req.body === 'string' ? { text: req.body } : (req.body ?? {});
    const text = str(b.text) || str(b.message) || str(b.body);
    const parsed = text ? parseAlert(text) : { merchant: null, amount: null, income: false, card: null };

    let amount = toCents(b.amount) ?? parsed.amount;
    if (amount == null || amount === 0) throw new HttpError(400, 'Could not find an amount');
    const type = str(b.type).toLowerCase();
    const income = type === 'income' || type === 'deposit' || (type === '' && parsed.income) || amount < 0 && type === 'refund';
    // Wallet and bank alerts report purchases as positive numbers. Money in is the exception.
    amount = income ? Math.abs(amount) : -Math.abs(amount);

    const rawMerchant = str(b.merchant) || str(b.name) || parsed.merchant || 'Unknown merchant';
    const merchant = cleanMerchant(rawMerchant);
    const date = isoDate(b.date);

    const cardHint = str(b.card) || str(b.account);
    const last4 = (cardHint.match(/\d{4}/)?.[0]) || parsed.card;
    const accts = all<any>(db, `select * from accounts where user_id=? and is_hidden=0 and item_id is null order by sort, id`, user.id);
    if (!accts.length) throw new HttpError(400, 'Add an account in Ledger first');
    const low = cardHint.toLowerCase();
    const acct = (last4 && accts.find((a) => a.mask === last4))
      || (low && accts.find((a) => a.name.toLowerCase().includes(low) || (low.length > 3 && low.includes(a.name.toLowerCase()))))
      || accts.find((a) => a.id === user.capture_account_id)
      || (income ? accts.find((a) => a.type === 'checking') : accts.find((a) => a.type === 'credit') || accts.find((a) => a.type === 'checking'))
      || accts.find((a) => a.type === 'checking') || accts[0];

    // Wallet can fire twice for one tap. Treat an identical capture in the last few minutes as the same one.
    const dup = get<any>(db, `select id from transactions where user_id=? and account_id=? and amount=? and lower(merchant)=lower(?) and needs_review=1 and created_at > datetime('now','-10 minutes')`, user.id, acct.id, amount, merchant);
    if (dup) return res.json({ ok: true, duplicate: true, id: dup.id });

    const cat = matchRule(loadRules(db, user.id), { name: rawMerchant, merchant })?.category_id ?? null;
    const row = run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, notes, is_manual, needs_review) values (?,?,?,?,?,?,?,?,1,1)`,
      user.id, acct.id, date, amount, rawMerchant, merchant, cat, text ? 'Captured from alert' : 'Captured from iPhone');
    run(db, 'update accounts set balance = balance + ? where id=?', amount, acct.id);
    res.status(201).json({ ok: true, id: row.id, merchant, amount: amount / 100, account: acct.name, categorized: cat != null });
  });

  return r;
}
