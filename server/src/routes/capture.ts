import express, { Router } from 'express';
import { all, get, run, type DB } from '../db.js';
import { randomToken, sha256 } from '../crypto.js';
import { HttpError, today } from '../util.js';
import { cleanMerchant } from '../categories.js';
import { suggestCategory } from '../recognize.js';
import { parseAlert, splitTransactions, toCents } from '../capture.js';
import { activeTrip, guessTripCat } from '../trips.js';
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


const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const FILLER = new Set(['card', 'credit', 'the', 'and', 'account', 'bank', 'rewards', 'reward']);
const ISSUER_ALIAS = new Set(['amex', 'american', 'express', 'chase', 'citi', 'capital', 'one', 'discover']);
/**
 * How well an account's name matches the text of an alert. "Amex Gold" matches "Amex Gold Card",
 * and also "American Express: Gold Card" because the issuer is recognised and the product word (Gold) is present.
 */
function nameScore(a: { name: string; institution: string | null }, hay: string): number {
  const has = (w: string) => hay.includes(' ' + w + ' ');
  const words = norm(a.name).split(' ').filter((w) => w.length >= 3 && !FILLER.has(w));
  if (!words.length) return 0;
  if (words.every(has)) return 10 + words.length;
  const inst = norm(a.institution ?? '').split(' ').filter((w) => w.length >= 3);
  const product = words.filter((w) => !inst.includes(w) && !ISSUER_ALIAS.has(w));
  const issuerSeen = inst.some(has) || (has('american') && has('express')) || has('amex');
  return product.length && issuerSeen && product.every(has) ? 5 + product.length : 0;
}

/**
 * Turn the text of an alert (or the fields a Shortcut sends) into a transaction waiting for review.
 * Shared by the token endpoint used by Shortcuts and by screenshot upload inside the app.
 */
export function captureTransaction(db: DB, user: { id: number; capture_account_id: number | null }, b: Record<string, unknown>, source: 'alert' | 'screenshot' = 'alert', sameBatch: number[] = []) {
  const text = str(b.text) || str(b.message) || str(b.body);
  const parsed = text ? parseAlert(text) : { merchant: null, amount: null, income: false, card: null, date: null };

  let amount = toCents(b.amount) ?? parsed.amount;
  if (amount == null || amount === 0) throw new HttpError(400, 'Could not find an amount');
  const type = str(b.type).toLowerCase();
  const income = type === 'income' || type === 'deposit' || (type === '' && parsed.income) || amount < 0 && type === 'refund';
  // Wallet and bank alerts report purchases as positive numbers. Money in is the exception.
  amount = income ? Math.abs(amount) : -Math.abs(amount);

  const rawMerchant = str(b.merchant) || str(b.name) || parsed.merchant || 'Unknown merchant';
  const merchant = cleanMerchant(rawMerchant);
  const date = str(b.date) ? isoDate(b.date) : parsed.date ?? (str(b.taken_at) ? isoDate(b.taken_at) : today());

  const cardHint = str(b.card) || str(b.account);
  const last4 = (cardHint.match(/\d{4}/)?.[0]) || parsed.card;
  const accts = all<any>(db, `select * from accounts where user_id=? and is_hidden=0 and item_id is null order by sort, id`, user.id);
  if (!accts.length) throw new HttpError(400, 'Add an account in Finance Pro first');
  const hay = ' ' + norm(`${cardHint} ${text}`) + ' ';
  // A card called "Amex Gold" matches an alert that says "Amex Gold Card". Longest name wins.
  const byName = accts.map((a) => ({ a, score: nameScore(a, hay) })).filter((x) => x.score > 0).sort((x, y) => y.score - x.score)[0]?.a;
  const acct = (last4 && accts.find((a) => a.mask === last4))
    || byName
    || accts.find((a) => a.id === user.capture_account_id)
    || (income ? accts.find((a) => a.type === 'checking') : accts.find((a) => a.type === 'credit') || accts.find((a) => a.type === 'checking'))
    || accts.find((a) => a.type === 'checking') || accts[0];

  // The same tap can fire twice, and the same screenshot can be uploaded twice. Treat those as one.
  const window = source === 'screenshot' ? "-1 day" : "-10 minutes";
  const dup = get<any>(db, `select id from transactions where user_id=? and account_id=? and amount=? and lower(merchant)=lower(?) and date=? and needs_review=1 and created_at > datetime('now','${window}')${sameBatch.length ? ` and id not in (${sameBatch.join(',')})` : ''}`, user.id, acct.id, amount, merchant, date);
  if (dup) return { ok: true, duplicate: true, id: dup.id, merchant, amount: amount / 100, date, account: acct.name, account_id: acct.id };

  const sug = suggestCategory(db, user.id, { name: rawMerchant, merchant, amount });
  const cat = sug.category_id;
  // On a trip? File spending under it so the trip budget tracks itself.
  const trip = amount < 0 ? activeTrip(db, user.id, date) : undefined;
  const catName = cat ? get<{ name: string }>(db, 'select name from categories where id=?', cat)?.name : null;
  const row = run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, cat_source, notes, is_manual, needs_review, trip_id, trip_cat) values (?,?,?,?,?,?,?,?,?,1,1,?,?)`,
    user.id, acct.id, date, amount, rawMerchant, merchant, cat, sug.source, source === 'screenshot' ? 'Captured from screenshot' : text ? 'Captured from alert' : 'Captured from iPhone', trip?.id ?? null, trip ? guessTripCat(catName) : null);
  run(db, 'update accounts set balance = balance + ? where id=?', amount, acct.id);
  return { ok: true, id: row.id, merchant, amount: amount / 100, date, account: acct.name, account_id: acct.id, category_id: cat, categorized: cat != null, category: catName, cat_source: sug.source, trip: trip?.id ?? null };
}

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
    const out = captureTransaction(db, user, b);
    res.status(out.duplicate ? 200 : 201).json(out);
  });

  return r;
}

/** Everything a screenshot holds. Each transaction is filed separately; a bad line never sinks the others. */
export function captureMany(db: DB, user: { id: number; capture_account_id: number | null }, b: { text: string; taken_at?: string; skip_income?: boolean }) {
  const known = all<{ name: string }>(db, 'select name from accounts where user_id=? and is_hidden=0', user.id).map((a) => norm(a.name));
  const segs = splitTransactions(b.text, new Date(), known);
  const items: any[] = [];
  const batch: number[] = [];
  let skippedIncome = 0;
  let firstError: HttpError | null = null;
  for (const s of segs) {
    if (b.skip_income && s.income) { skippedIncome++; continue; }
    try {
      const r = captureTransaction(db, user, { text: s.text, merchant: s.merchant ?? undefined, date: s.date ?? undefined, taken_at: b.taken_at }, 'screenshot', batch);
      if (!r.duplicate) batch.push(r.id);
      items.push(r);
    } catch (e) { if (e instanceof HttpError) firstError ??= e; else throw e; }
  }
  if (!items.length && !skippedIncome) throw firstError ?? new HttpError(400, 'Could not find an amount');
  return { items, skipped_income: skippedIncome };
}
