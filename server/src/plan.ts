import { all, get, run, type DB } from './db.js';
import { addDays, diffDays, monthEnd, monthStart, parseDate, today } from './util.js';
import { budgetSummary } from './budget.js';
import { upcoming } from './recurring.js';

export interface PlanItem {
  id: number; user_id: number; title: string; note: string; icon: string; period: 'daily' | 'weekly' | 'monthly' | 'once';
  day: number | null; due_date: string | null; time_of_day: 'morning' | 'afternoon' | 'evening' | 'anytime';
  goal_id: number | null; amount: number | null; archived: number; sort: number; created_at: string;
}

/** Weeks start on Monday (0) through Sunday (6). */
export const weekday = (d: string) => (parseDate(d).getDay() + 6) % 7;
export const weekStart = (d: string) => addDays(d, -weekday(d));

const dayOfMonth = (d: string) => parseDate(d).getDate();
const lastDay = (d: string) => dayOfMonth(monthEnd(d));

/** The key a check is stored under, so "any day this week" items stay checked for the whole week. */
export function periodKey(it: PlanItem, d: string): string {
  switch (it.period) {
    case 'daily': return d;
    case 'once': return it.due_date ?? d;
    case 'weekly': return it.day == null ? weekStart(d) : d;
    case 'monthly': return it.day == null ? monthStart(d) : d;
  }
}

/** Items that belong to one specific calendar day (as opposed to "sometime this week"). */
export const isScheduled = (it: PlanItem) => it.period === 'daily' || it.period === 'once' || it.day != null;

export function occursOn(it: PlanItem, d: string): boolean {
  if (it.period !== 'once' && it.created_at.slice(0, 10) > d) return false;
  switch (it.period) {
    case 'daily': return true;
    case 'once': return it.due_date === d;
    case 'weekly': return it.day == null || weekday(d) === it.day;
    case 'monthly': return it.day == null || dayOfMonth(d) === Math.min(it.day, lastDay(d));
  }
}

export const loadItems = (db: DB, userId: number) =>
  all<PlanItem>(db, 'select * from plan_items where user_id=? and archived=0 order by sort, id', userId);

export function loadChecks(db: DB, userId: number, from: string, to: string): Set<string> {
  const rows = all<{ item_id: number; period_key: string }>(db,
    `select c.item_id, c.period_key from plan_checks c join plan_items i on i.id=c.item_id where i.user_id=? and c.period_key between ? and ?`, userId, from, to);
  return new Set(rows.map((r) => `${r.item_id}|${r.period_key}`));
}

export const isDone = (checks: Set<string>, it: PlanItem, d: string) => checks.has(`${it.id}|${periodKey(it, d)}`);

/** Consecutive days with every scheduled item done. Days with nothing scheduled are skipped; today never breaks a streak. */
export function streak(db: DB, userId: number, now = today()): number {
  const items = loadItems(db, userId);
  const from = addDays(now, -120);
  const checks = loadChecks(db, userId, from, now);
  let n = 0;
  for (let d = now; d >= from; d = addDays(d, -1)) {
    const todays = items.filter((it) => isScheduled(it) && occursOn(it, d));
    if (!todays.length) continue;
    const done = todays.every((it) => isDone(checks, it, d));
    if (done) n++;
    else if (d !== now) break;
  }
  return n;
}

export function seedPlan(db: DB, userId: number, createdAt?: string) {
  const add = (title: string, note: string, icon: string, period: string, day: number | null, tod: string, sort: number) =>
    run(db, `insert into plan_items (user_id, title, note, icon, period, day, time_of_day, sort${createdAt ? ', created_at' : ''}) values (?,?,?,?,?,?,?,?${createdAt ? ',?' : ''})`,
      userId, title, note, icon, period, day, tod, sort, ...(createdAt ? [createdAt] : []));
  return [
    add("Log today's spending", 'Habit', 'pen-line', 'daily', null, 'evening', 1),
    add('Look over your budgets', 'Weekly check-in', 'piggy-bank', 'weekly', 6, 'morning', 2),
    add('Review your subscriptions', 'Monthly check-in', 'repeat', 'monthly', 1, 'anytime', 3),
  ];
}

/** What to do with the rest of the month, based on budgets (or recent history when there are none). */
export function safeToSpend(db: DB, userId: number, now = today()) {
  const b = budgetSummary(db, userId, now.slice(0, 7));
  const daysLeft = diffDays(monthEnd(now), now) + 1;
  if (b.items.length) {
    const left = b.totals.available - b.totals.spent;
    return { mode: 'budget' as const, left, per_day: left > 0 ? Math.floor(left / daysLeft) : 0, days_left: daysLeft, spent: b.totals.spent, budget: b.totals.available };
  }
  const prev = get<{ v: number | null }>(db, `select -sum(t.amount) v from transactions t join accounts a on a.id=t.account_id left join categories c on c.id=t.category_id
    where t.user_id=? and t.excluded=0 and a.is_hidden=0 and t.date between ? and ? and coalesce(c.kind, case when t.amount<0 then 'expense' else 'income' end)='expense'`,
    userId, addDays(monthStart(now), -90), addDays(monthStart(now), -1))?.v ?? 0;
  const avg = Math.round(prev / 3);
  if (avg <= 0) return { mode: 'none' as const, left: 0, per_day: 0, days_left: daysLeft, spent: b.totals.spent + b.totals.unbudgetedSpent, budget: 0 };
  const spent = b.totals.unbudgetedSpent;
  const left = avg - spent;
  return { mode: 'average' as const, left, per_day: left > 0 ? Math.floor(left / daysLeft) : 0, days_left: daysLeft, spent, budget: avg };
}

export type PriorityDetail =
  | { kind: 'goal'; saved: number; target: number; target_date: string | null }
  | { kind: 'budget'; spent: number; budget: number }
  | { kind: 'bills'; total: number; count: number };
export interface Priority { n: number; title: string; detail: PriorityDetail; progress: number | null; to: string; tone: 'good' | 'warn' | 'bad' | 'info' }

/** Up to three things worth caring about right now. The client turns the numbers into words and money formatting. */
export function priorities(db: DB, userId: number, now = today()): Priority[] {
  const out: Omit<Priority, 'n'>[] = [];
  const goal = get<any>(db, `select * from goals where user_id=? and archived=0 and saved < target order by (saved*1.0/target) asc, target_date is null, target_date limit 1`, userId);
  if (goal) {
    out.push({ title: `Fund ${goal.name}`, detail: { kind: 'goal', saved: goal.saved, target: goal.target, target_date: goal.target_date ?? null }, progress: Math.min(1, goal.saved / goal.target), to: '/goals', tone: 'info' });
  }
  const b = budgetSummary(db, userId, now.slice(0, 7));
  const hot = [...b.items].filter((i) => i.available > 0).sort((x, y) => y.spent / y.available - x.spent / x.available)[0];
  if (hot && hot.spent / hot.available >= 0.6) {
    const ratio = hot.spent / hot.available;
    out.push({ title: ratio >= 1 ? `${hot.name} is over budget` : `Watch ${hot.name}`, detail: { kind: 'budget', spent: hot.spent, budget: hot.available }, progress: Math.min(1, ratio), to: '/budgets', tone: ratio >= 1 ? 'bad' : 'warn' });
  } else if (b.items.length) {
    out.push({ title: 'Stay inside your budgets', detail: { kind: 'budget', spent: b.totals.spent, budget: b.totals.available }, progress: b.totals.available ? Math.min(1, b.totals.spent / b.totals.available) : 0, to: '/budgets', tone: 'good' });
  }
  const week = upcoming(db, userId, 7).filter((u) => u.kind !== 'income');
  if (week.length) {
    const total = week.reduce((s, u) => s + Math.abs(u.amount), 0);
    out.push({ title: week.length === 1 ? `1 bill coming up` : `${week.length} bills coming up`, detail: { kind: 'bills', total, count: week.length }, progress: null, to: '/recurring', tone: 'info' });
  }
  return out.slice(0, 3).map((p, i) => ({ n: i + 1, ...p }));
}
