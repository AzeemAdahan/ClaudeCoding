import { all, get, type DB } from './db.js';
import { addMonths, monthEnd, monthStart, today } from './util.js';
import { KIND, TX_FROM, TX_OK } from './sql.js';

/** Expense totals per category for a date window, as a map of category id to cents spent (never negative). */
export function spendByCategory(db: DB, userId: number, from: string, to: string): Map<number | null, number> {
  const rows = all<{ category_id: number | null; spent: number }>(db,
    `select t.category_id, -sum(t.amount) spent from ${TX_FROM}
     where ${TX_OK} and t.date between ? and ? and coalesce(c.kind,'expense')='expense' group by t.category_id`, userId, from, to);
  return new Map(rows.map((r) => [r.category_id, Math.max(0, r.spent)]));
}

export function incomeBetween(db: DB, userId: number, from: string, to: string): number {
  return get<{ v: number }>(db, `select coalesce(sum(t.amount),0) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='income'`, userId, from, to)?.v ?? 0;
}

/** Budgets for one month. Rollover budgets carry last month's leftover (or overspend) forward. */
export function budgetSummary(db: DB, userId: number, month = today().slice(0, 7)) {
  const first = month + '-01';
  const from = monthStart(first), to = monthEnd(first);
  const prevFrom = addMonths(from, -1, 1), prevTo = monthEnd(prevFrom);
  const spentBy = spendByCategory(db, userId, from, to);
  const prevBy = spendByCategory(db, userId, prevFrom, prevTo);
  const items = all<any>(db, `select b.id, b.category_id, b.amount, b.rollover, c.name, c.color, c.icon from budgets b join categories c on c.id=b.category_id where b.user_id=? order by b.amount desc`, userId)
    .map((b) => {
      const carry = b.rollover ? b.amount - (prevBy.get(b.category_id) ?? 0) : 0;
      return { ...b, rollover: Boolean(b.rollover), carry, available: b.amount + carry, spent: spentBy.get(b.category_id) ?? 0 };
    });
  const budgeted = new Set(items.map((i) => i.category_id));
  const unbudgeted = all<any>(db, `select id category_id, name, color, icon from categories where user_id=? and kind='expense'`, userId)
    .map((c) => ({ ...c, spent: spentBy.get(c.category_id) ?? 0 }))
    .filter((c) => !budgeted.has(c.category_id) && c.spent > 0)
    .sort((a, b) => b.spent - a.spent);
  const sum = (f: (i: (typeof items)[number]) => number) => items.reduce((s, i) => s + f(i), 0);
  const expected = get<{ v: number | null }>(db, `select sum(case when frequency='weekly' then amount*52.0/12 when frequency='biweekly' then amount*26.0/12 when frequency='quarterly' then amount/3.0 when frequency='yearly' then amount/12.0 else amount end) v
    from recurring where user_id=? and kind='income' and status='active'`, userId)?.v ?? 0;
  return {
    month, items, unbudgeted, income: incomeBetween(db, userId, from, to), expected_income: Math.round(expected),
    totals: { budgeted: sum((i) => i.amount), available: sum((i) => i.available), spent: sum((i) => i.spent), unbudgetedSpent: unbudgeted.reduce((s, i) => s + i.spent, 0) },
  };
}

/** Average monthly spend per category over the last three full months, rounded to the nearest $5. */
export function suggestBudgets(db: DB, userId: number) {
  const now = today();
  const from = addMonths(monthStart(now), -3, 1), to = monthEnd(addMonths(monthStart(now), -1, 1));
  const rows = all<{ category_id: number; name: string; color: string; icon: string; total: number }>(db,
    `select c.id category_id, c.name, c.color, c.icon, -sum(t.amount) total from ${TX_FROM}
     where ${TX_OK} and t.date between ? and ? and c.kind='expense' group by c.id having -sum(t.amount) > 0 order by total desc`, userId, from, to);
  return rows.map((r) => ({ ...r, suggested: Math.max(500, Math.round(r.total / 3 / 500) * 500) })).filter((r) => r.total / 3 >= 1000);
}
