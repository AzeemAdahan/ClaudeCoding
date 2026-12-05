/** Deep numbers for one account, with extra care for credit cards: statement cycles, utilization, due dates, interest. */
import { all, get, type DB } from './db.js';
import { addDays, addMonths, diffDays, HttpError, monthEnd, monthStart, today } from './util.js';
import { KIND } from './sql.js';
import { simulatePayoff } from './debt.js';

const FROM = `transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id`;
const BASE = `t.account_id = ? and t.excluded = 0`;
// Net spending on an account: purchases minus refunds. Transfers (card payments) are not spending.
const NET = `-coalesce(sum(case when ${KIND} != 'transfer' then t.amount end), 0)`;

const clip = (y: number, m: number, d: number) => {
  const last = new Date(y, m + 1, 0).getDate();
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

/** The statement period that contains `date`, for a card whose statement closes on `day` of each month. */
export function cycleFor(date: string, day: number): { start: string; end: string } {
  const [y, m, d] = date.split('-').map(Number);
  const thisClose = clip(y, m - 1, day);
  const end = date <= thisClose ? thisClose : clip(m === 12 ? y + 1 : y, m % 12, day);
  const prevMonth = new Date(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 2, 1);
  const prevClose = clip(prevMonth.getFullYear(), prevMonth.getMonth(), day);
  return { start: addDays(prevClose, 1), end };
}

/** The next time a day-of-month comes around, today included. */
export function nextDay(date: string, day: number): string {
  const [y, m] = date.split('-').map(Number);
  const here = clip(y, m - 1, day);
  return here >= date ? here : clip(m === 12 ? y + 1 : y, m % 12, day);
}

interface Acct { id: number; type: string; balance: number; apr: number; min_payment: number; credit_limit: number; statement_day: number | null; due_day: number | null; rewards_rate: number }

const sums = (db: DB, aid: number, from: string, to: string) => {
  const r = get<{ spent: number; n: number; paid: number }>(db, `select ${NET} spent, count(case when ${KIND} != 'transfer' then 1 end) n,
      coalesce(sum(case when ${KIND} = 'transfer' and t.amount > 0 then t.amount end), 0) paid
    from ${FROM} where ${BASE} and t.date between ? and ?`, aid, from, to)!;
  return { spent: r.spent, count: r.n, payments: r.paid };
};

export function accountDetail(db: DB, userId: number, aid: number, period: string) {
  const a = get<Acct & Record<string, any>>(db, 'select * from accounts where id=? and user_id=?', aid, userId);
  if (!a) throw new HttpError(404, 'Account not found');
  const now = today();
  const isCard = a.type === 'credit';
  const day = a.statement_day && a.statement_day >= 1 && a.statement_day <= 31 ? a.statement_day : null;

  // The window the category and merchant breakdown looks at.
  const cycle = isCard && day ? cycleFor(now, day) : { start: monthStart(now), end: monthEnd(now) };
  const win = (() => {
    switch (period) {
      case 'month': return { from: monthStart(now), to: monthEnd(now), label: 'This month' };
      case '90d': return { from: addDays(now, -89), to: now, label: 'Last 90 days' };
      case 'ytd': return { from: `${now.slice(0, 4)}-01-01`, to: now, label: 'This year' };
      case '12m': return { from: addMonths(monthStart(now), -11), to: monthEnd(now), label: 'Last 12 months' };
      default: return { from: cycle.start, to: cycle.end, label: isCard && day ? 'This statement' : 'This month' };
    }
  })();

  const categories = all<any>(db, `select c.id category_id, coalesce(c.name,'Uncategorized') name, coalesce(c.color,'#8b95a7') color, coalesce(c.icon,'circle-help') icon, ${NET} amount, count(*) count
    from ${FROM} where ${BASE} and ${KIND} = 'expense' and t.date between ? and ? group by c.id order by amount desc`, aid, win.from, win.to).filter((c) => c.amount > 0);
  const catTotal = categories.reduce((s, c) => s + c.amount, 0);
  categories.forEach((c) => { c.pct = catTotal ? c.amount / catTotal : 0; });

  const merchants = all<any>(db, `select t.merchant, -sum(t.amount) amount, count(*) count, max(t.date) last from ${FROM}
    where ${BASE} and ${KIND} = 'expense' and t.date between ? and ? group by lower(t.merchant) having sum(t.amount) < 0 order by amount desc limit 8`, aid, win.from, win.to);

  const months: { month: string; spent: number; payments: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const ms = addMonths(monthStart(now), -i, 1);
    const s = sums(db, aid, ms, monthEnd(ms));
    months.push({ month: ms.slice(0, 7), spent: s.spent, payments: s.payments });
  }
  const full = months.slice(0, 11).slice(-6); // last six complete months
  const avgMonth = full.length ? Math.round(full.reduce((s, m) => s + m.spent, 0) / full.length) : 0;

  const cycles: { start: string; end: string; spent: number; count: number; payments: number }[] = [];
  if (isCard && day) {
    let cur = cycle;
    for (let i = 0; i < 6; i++) {
      cycles.push({ ...cur, ...sums(db, aid, cur.start, cur.end) });
      cur = cycleFor(addDays(cur.start, -1), day);
    }
  }

  const payments = all<any>(db, `select t.id, t.date, t.amount, t.merchant from ${FROM} where ${BASE} and ${KIND} = 'transfer' and t.amount > 0 order by t.date desc, t.id desc limit 12`, aid);
  const recent = all<any>(db, `select t.id, t.date, t.amount, t.merchant, t.needs_review, c.name category_name, c.color category_color from ${FROM} where ${BASE} order by t.date desc, t.id desc limit 10`, aid);
  const subs = all<any>(db, `select r.id, r.name, r.amount, r.frequency, r.next_due, r.kind from recurring r where r.user_id=? and r.account_id=? and r.status='active' and r.kind != 'income' order by r.next_due`, userId, aid);
  const biggest = get<any>(db, `select t.merchant, -t.amount amount, t.date from ${FROM} where ${BASE} and ${KIND} = 'expense' and t.date between ? and ? order by t.amount asc limit 1`, aid, win.from, win.to);
  const review = get<{ n: number }>(db, 'select count(*) n from transactions where account_id=? and needs_review=1', aid)!.n;
  const total = get<{ n: number; first: string | null }>(db, 'select count(*) n, min(date) first from transactions where account_id=?', aid)!;
  const monthSum = sums(db, aid, monthStart(now), monthEnd(now));

  let card: any = null;
  if (isCard) {
    const owed = Math.max(0, -a.balance);
    const limit = a.credit_limit || 0;
    const cur = sums(db, aid, cycle.start, cycle.end);
    const prev = day ? cycles[1] : undefined;
    const elapsed = Math.max(1, Math.min(diffDays(cycle.end, cycle.start) + 1, diffDays(now, cycle.start) + 1));
    const len = diffDays(cycle.end, cycle.start) + 1;
    const lastClose = day ? addDays(cycle.start, -1) : null;
    // What the last statement probably said: today's balance, minus what was charged since, plus what was paid since.
    const since = lastClose ? sums(db, aid, addDays(lastClose, 1), now) : null;
    const statement = since ? Math.max(0, owed - (since.spent) + since.payments) : null;
    const dueDate = a.due_day ? nextDay(now, a.due_day) : null;
    const apr = a.apr || 0;
    const payoff = owed > 0 && a.min_payment > 0 && apr > 0 ? simulatePayoff([{ id: a.id, name: 'card', balance: owed, apr, min_payment: a.min_payment }], 0, 'avalanche') : null;
    const pay = (pct: number) => (limit ? Math.max(0, owed - Math.floor(limit * pct)) : null);
    card = {
      owed, limit, available: limit ? Math.max(0, limit - owed) : null, utilization: limit ? owed / limit : null,
      statement_day: day, due_day: a.due_day || null, apr, min_payment: a.min_payment, rewards_rate: a.rewards_rate || 0,
      cycle: { ...cycle, ...cur, day: elapsed, length: len, days_left: Math.max(0, diffDays(cycle.end, now)), projected: day ? Math.round((cur.spent / elapsed) * len) : null, prev_spent: prev?.spent ?? null },
      statement_balance: statement, next_due: dueDate, days_to_due: dueDate ? diffDays(dueDate, now) : null,
      pay_to_30: pay(0.3), pay_to_10: pay(0.1),
      interest_per_month: apr && owed ? Math.round((owed * apr) / 100 / 12) : 0,
      interest_if_unpaid: apr && statement ? Math.round((statement * apr) / 100 / 12) : 0,
      payoff_minimum: payoff && !payoff.capped ? { months: payoff.months, interest: payoff.total_interest } : payoff ? { months: null, interest: null } : null,
      rewards_cycle: a.rewards_rate ? Math.round((cur.spent * a.rewards_rate) / 100) : null,
      rewards_year: a.rewards_rate ? Math.round((sums(db, aid, `${now.slice(0, 4)}-01-01`, now).spent * a.rewards_rate) / 100) : null,
    };
  }

  return {
    account: a, card, window: win,
    summary: { month_spent: monthSum.spent, month_count: monthSum.count, avg_month: avgMonth, window_spent: catTotal, window_count: categories.reduce((n, c) => n + c.count, 0), transactions: total.n, since: total.first, review, biggest: biggest ?? null },
    categories, merchants, months, cycles, payments, recent, subscriptions: subs,
  };
}

/** One line per credit card for the overview strip. */
export function cardsOverview(db: DB, userId: number) {
  const now = today();
  const rows = all<Acct & Record<string, any>>(db, `select * from accounts where user_id=? and type='credit' and is_hidden=0 order by sort, id`, userId);
  const cards = rows.map((a) => {
    const day = a.statement_day && a.statement_day >= 1 && a.statement_day <= 31 ? a.statement_day : null;
    const cyc = day ? cycleFor(now, day) : { start: monthStart(now), end: monthEnd(now) };
    const cur = sums(db, a.id, cyc.start, cyc.end);
    const month = sums(db, a.id, monthStart(now), monthEnd(now));
    const owed = Math.max(0, -a.balance);
    const due = a.due_day ? nextDay(now, a.due_day) : null;
    return { id: a.id, name: a.name, mask: a.mask, institution: a.institution, owed, limit: a.credit_limit || 0, utilization: a.credit_limit ? owed / a.credit_limit : null,
      cycle_spent: cur.spent, month_spent: month.spent, next_due: due, days_to_due: due ? diffDays(due, now) : null, min_payment: a.min_payment, apr: a.apr };
  });
  const owed = cards.reduce((s, c) => s + c.owed, 0), limit = cards.reduce((s, c) => s + c.limit, 0);
  const monthTotal = cards.reduce((s, c) => s + c.month_spent, 0);
  const dues = cards.filter((c) => c.next_due && c.owed > 0).sort((x, y) => (x.next_due! < y.next_due! ? -1 : 1));
  return { cards: cards.map((c) => ({ ...c, share: monthTotal ? c.month_spent / monthTotal : 0 })), totals: { owed, limit, utilization: limit ? owed / limit : null, month_spent: monthTotal }, next_due: dues[0] ?? null };
}
