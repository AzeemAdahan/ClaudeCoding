import { all, get, run, tx, type DB } from './db.js';
import { addDays, addMonths, diffDays, today } from './util.js';
import { merchantKey } from './categories.js';

export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export const MONTHLY_FACTOR: Record<Frequency, number> = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };

export function advance(date: string, freq: Frequency): string {
  switch (freq) {
    case 'weekly': return addDays(date, 7);
    case 'biweekly': return addDays(date, 14);
    case 'monthly': return addMonths(date, 1);
    case 'quarterly': return addMonths(date, 3);
    case 'yearly': return addMonths(date, 12);
  }
}

/** First occurrence on or after `from`, stepping from `anchor`. */
export function nextOnOrAfter(anchor: string, freq: Frequency, from: string): string {
  let d = anchor;
  let guard = 0;
  while (d < from && guard++ < 2000) d = advance(d, freq);
  return d;
}

const SUBSCRIPTION_RE = /netflix|spotify|hulu|disney|hbo|\bmax\b|paramount|peacock|apple (music|tv|one|icloud)|icloud|youtube|google (one|storage)|adobe|dropbox|openai|chatgpt|anthropic|claude|github|notion|slack|zoom|audible|kindle|nytimes|new york times|wsj|washington post|patreon|substack|planet fitness|peloton|equinox|crunchyroll|twitch|xbox|playstation|nintendo|amazon prime|prime video|microsoft 365|office 365|canva|figma|1password|lastpass|vpn|duolingo|headspace|calm\b|masterclass|linkedin|tinder|bumble|hinge|gym|fitness/i;

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mode = <T>(a: T[]): T | undefined => {
  const c = new Map<T, number>();
  for (const v of a) c.set(v, (c.get(v) || 0) + 1);
  return [...c.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
};

function cadence(intervals: number[]): { freq: Frequency; nominal: number } | null {
  const m = median(intervals);
  const table: [Frequency, number, number, number][] = [
    ['weekly', 7, 5, 9],
    ['biweekly', 14, 12, 16],
    ['monthly', 30.4, 26, 35],
    ['quarterly', 91, 80, 100],
    ['yearly', 365, 340, 390],
  ];
  for (const [freq, nominal, lo, hi] of table) {
    if (m >= lo && m <= hi) {
      const tol = Math.max(3, nominal * 0.12);
      const ok = intervals.filter((i) => Math.abs(i - nominal) <= tol).length / intervals.length;
      if (ok >= 0.7) return { freq, nominal };
    }
  }
  return null;
}

interface Row { id: number; date: string; amount: number; merchant: string; category_id: number | null; account_id: number; cat_name: string | null; kind: string | null }

/** Scan transaction history for repeating charges and deposits. Adds new items, never touches existing ones. */
export function detectRecurring(db: DB, userId: number): number {
  const now = today();
  const rows = all<Row>(db, `
    select t.id, t.date, t.amount, t.merchant, t.category_id, t.account_id, c.name cat_name, c.kind
    from transactions t left join categories c on c.id = t.category_id
    where t.user_id=? and t.pending=0 and t.excluded=0 and t.date >= ?
    order by t.date`, userId, addDays(now, -460));

  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.kind === 'transfer') continue;
    const key = merchantKey(r.merchant) + (r.amount > 0 ? '|in' : '|out');
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }

  const existing = new Set(all<{ match_pattern: string | null }>(db, 'select match_pattern from recurring where user_id=?', userId).map((r) => r.match_pattern));
  let added = 0;

  tx(db, () => {
    for (const [gk, list] of groups) {
      const pattern = gk.replace(/\|(in|out)$/, '');
      if (!pattern || existing.has(pattern) || list.length < 2) continue;
      // Collapse same-day duplicates so a double swipe doesn't look like a cadence.
      const days = [...new Set(list.map((r) => r.date))].sort();
      if (days.length < 3 && !(days.length === 2 && diffDays(days[1], days[0]) >= 340)) continue;
      const intervals = days.slice(1).map((d, i) => diffDays(d, days[i]));
      const cad = cadence(intervals);
      if (!cad) continue;

      const income = list[0].amount > 0;
      const amts = list.map((r) => Math.abs(r.amount));
      const med = median(amts);
      const stable = amts.filter((a) => Math.abs(a - med) <= med * 0.15).length / amts.length;
      const catName = mode(list.map((r) => r.cat_name || ''));
      const variableOk = ['Utilities', 'Insurance', 'Housing', 'Loan Payments', 'Taxes'].includes(catName || '');
      if (cad.freq === 'weekly' || cad.freq === 'biweekly') { if (stable < 0.8 && !income) continue; }
      else if (stable < 0.6 && !variableOk && !income) continue;
      if (income && stable < 0.4) continue;

      const last = list[list.length - 1];
      if (diffDays(now, last.date) > cad.nominal * 1.6 + 5) continue; // stopped recurring

      // Current price = last charge; detect a recent price change by walking back through the run of equal charges.
      const lastAmt = Math.abs(last.amount);
      let i = list.length - 1;
      while (i > 0 && Math.abs(Math.abs(list[i - 1].amount) - lastAmt) <= lastAmt * 0.01) i--;
      const prev = i > 0 && Math.abs(Math.abs(list[i - 1].amount) - lastAmt) >= lastAmt * 0.03 ? Math.abs(list[i - 1].amount) : null;
      const variable = stable < 0.6;
      const amount = variable ? Math.round(median(amts.slice(-3))) : lastAmt;

      const kind = income ? 'income' : SUBSCRIPTION_RE.test(last.merchant) || catName === 'Subscriptions' ? 'subscription' : 'bill';
      const nextDue = advance(last.date, cad.freq);
      const catId = mode(list.map((r) => r.category_id).filter((x): x is number => x != null)) ?? null;
      const acct = mode(list.map((r) => r.account_id)) ?? null;

      run(db, `insert into recurring (user_id, name, kind, amount, prev_amount, frequency, next_due, last_paid, category_id, account_id, match_pattern, auto_detected)
               values (?,?,?,?,?,?,?,?,?,?,?,1)`,
        userId, last.merchant, kind, income ? amount : -amount, prev && !variable ? (income ? prev : -prev) : null, cad.freq, nextDue, last.date, catId, acct, pattern);
      existing.add(pattern);
      added++;
    }
  });
  return added;
}

/** After new transactions land: record payments, roll due dates forward, pick up price changes. */
export function refreshRecurring(db: DB, userId: number) {
  const items = all<any>(db, `select * from recurring where user_id=? and status in ('active','paused') and match_pattern is not null`, userId);
  if (!items.length) return;
  const since = addDays(today(), -400);
  const txs = all<{ date: string; amount: number; merchant: string }>(db,
    `select date, amount, merchant from transactions where user_id=? and pending=0 and date >= ? order by date`, userId, since);
  const keyed = txs.map((t) => ({ ...t, key: merchantKey(t.merchant) }));

  tx(db, () => {
    for (const it of items) {
      const p = it.match_pattern as string;
      const hits = keyed.filter((t) => (t.key === p || (p.length >= 5 && t.key.includes(p))) && (it.amount < 0 ? t.amount < 0 : t.amount > 0));
      if (!hits.length) continue;
      const latest = hits[hits.length - 1];
      if (it.last_paid && latest.date <= it.last_paid) continue;
      let amount = it.amount, prev = it.prev_amount;
      if (it.auto_detected) {
        const drift = Math.abs(latest.amount - it.amount) / Math.max(1, Math.abs(it.amount));
        if (drift >= 0.02 && drift < 1) { prev = it.amount; amount = latest.amount; }
      }
      run(db, 'update recurring set last_paid=?, next_due=?, amount=?, prev_amount=? where id=?',
        latest.date, nextOnOrAfter(advance(latest.date, it.frequency), it.frequency, addDays(latest.date, 1)), amount, prev, it.id);
    }
  });
}

export function monthlyEquivalent(amount: number, freq: Frequency) {
  return Math.round(amount * MONTHLY_FACTOR[freq]);
}

export function upcoming(db: DB, userId: number, days: number) {
  const now = today();
  const end = addDays(now, days);
  const items = all<any>(db, `select r.*, c.name category_name, c.color category_color from recurring r left join categories c on c.id=r.category_id where r.user_id=? and r.status='active'`, userId);
  const out: any[] = [];
  for (const it of items) {
    let d = it.next_due as string;
    let guard = 0;
    // Show an overdue item once, on its original date, then project forward.
    while (d <= end && guard++ < 60) {
      out.push({ recurring_id: it.id, name: it.name, kind: it.kind, amount: it.amount, frequency: it.frequency, date: d, overdue: d < now, category_name: it.category_name, category_color: it.category_color, account_id: it.account_id });
      d = advance(d, it.frequency);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function recurringTotals(db: DB, userId: number) {
  const rows = all<any>(db, `select kind, amount, frequency from recurring where user_id=? and status='active'`, userId);
  const t = { bills: 0, subscriptions: 0, income: 0 };
  for (const r of rows) {
    const m = monthlyEquivalent(r.amount, r.frequency);
    if (r.kind === 'income') t.income += m;
    else if (r.kind === 'subscription') t.subscriptions += -m;
    else t.bills += -m;
  }
  return t;
}

export const _get = get;
