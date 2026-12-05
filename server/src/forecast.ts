import { all, get, type DB } from './db.js';
import { addDays, diffDays, today } from './util.js';
import { KIND, TX_FROM, TX_OK } from './sql.js';
import { monthlyEquivalent, upcoming } from './recurring.js';

export interface ForecastPoint { date: string; balance: number; events: { name: string; amount: number }[] }

/** Project cash over the next N days: today's cash, known bills and paychecks, and everyday spending at your recent pace. */
export function forecast(db: DB, userId: number, days = 60) {
  const now = today();
  const cash = all<{ balance: number }>(db, `select balance from accounts where user_id=? and is_hidden=0 and type in ('checking','savings','cash')`, userId);
  if (!cash.length) return { start: 0, per_day: 0, points: [] as ForecastPoint[], low: null as null | { date: string; balance: number }, end: 0, has_cash: false };
  const start = cash.reduce((s, a) => s + a.balance, 0);

  const first = get<{ d: string | null }>(db, 'select min(date) d from transactions where user_id=?', userId)?.d;
  const from = addDays(now, -90);
  const span = Math.max(14, Math.min(90, first ? diffDays(now, first > from ? first : from) + 1 : 90));
  const spent = get<{ v: number | null }>(db, `select -sum(t.amount) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='expense'`, userId, addDays(now, -span + 1), now)?.v ?? 0;
  const recurring = all<any>(db, `select amount, frequency from recurring where user_id=? and status='active' and kind != 'income'`, userId);
  const recurringMonthly = recurring.reduce((s, r) => s - monthlyEquivalent(r.amount, r.frequency), 0);
  const perDay = Math.max(0, Math.round((spent / span) * 30 - recurringMonthly) / 30);

  const events = upcoming(db, userId, days);
  const byDate = new Map<string, { name: string; amount: number }[]>();
  for (const e of events) {
    const d = e.date < now ? now : e.date;
    byDate.set(d, [...(byDate.get(d) ?? []), { name: e.name, amount: e.amount }]);
  }
  const points: ForecastPoint[] = [];
  let bal = start;
  for (let i = 0; i <= days; i++) {
    const d = addDays(now, i);
    const ev = byDate.get(d) ?? [];
    for (const e of ev) bal += e.amount;
    if (i > 0) bal -= perDay;
    points.push({ date: d, balance: Math.round(bal), events: ev });
  }
  const low = points.reduce((m, p) => (p.balance < m.balance ? p : m), points[0]);
  return { start, per_day: Math.round(perDay), points, low: { date: low.date, balance: low.balance }, end: points[points.length - 1].balance, has_cash: true };
}
