import { all, get, type DB } from './db.js';
import { addDays, addMonths, diffDays, monthEnd, monthStart, parseDate, today } from './util.js';
import { KIND, TX_FROM, TX_OK } from './sql.js';
import { budgetSummary } from './budget.js';
import { monthlyEquivalent, upcoming } from './recurring.js';
import { forecast } from './forecast.js';

export interface Insight { id: string; tone: 'good' | 'warn' | 'bad' | 'info'; icon: string; title: string; body: string; to?: string }

/** Plain-language observations about the numbers. Each rule is small and only speaks up when it has something worth saying. */
export function buildInsights(db: DB, userId: number): Insight[] {
  const now = today();
  const cur = get<{ currency: string }>(db, 'select currency from users where id=?', userId)?.currency ?? 'USD';
  const nf = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 });
  const $ = (c: number) => nf.format(Math.abs(c) / 100);
  const out: Insight[] = [];

  const dom = parseDate(now).getDate();
  const mStart = monthStart(now);
  const pStart = addMonths(mStart, -1, 1);
  const pSame = addDays(pStart, dom - 1) > monthEnd(pStart) ? monthEnd(pStart) : addDays(pStart, dom - 1);

  const spend = (from: string, to: string) => get<{ v: number | null }>(db, `select -sum(t.amount) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='expense'`, userId, from, to)?.v ?? 0;
  const income = (from: string, to: string) => get<{ v: number | null }>(db, `select sum(t.amount) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='income'`, userId, from, to)?.v ?? 0;

  // Pace against last month, same point in the month
  const spentNow = spend(mStart, now), spentThen = spend(pStart, pSame);
  if (spentThen > 5000 && dom >= 5) {
    const diff = spentNow - spentThen, pct = Math.round((diff / spentThen) * 100);
    if (pct >= 20 && diff > 5000) out.push({ id: 'pace-up', tone: 'warn', icon: 'trending-up', title: `Spending is running ${pct}% ahead of last month`, body: `You've spent ${$(spentNow)} so far, against ${$(spentThen)} at this point last month.`, to: '/reports' });
    else if (pct <= -15 && -diff > 5000) out.push({ id: 'pace-down', tone: 'good', icon: 'trending-down', title: `Spending is ${-pct}% lower than last month`, body: `${$(-diff)} less than this point last month. Nice.`, to: '/reports' });
  }

  // Biggest category jump
  const cats = (from: string, to: string) => new Map(all<{ name: string; v: number }>(db, `select c.name, -sum(t.amount) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and c.kind='expense' group by c.id`, userId, from, to).map((r) => [r.name, r.v]));
  const now_ = cats(mStart, now), then_ = cats(pStart, pSame);
  let jump: { name: string; diff: number; pct: number } | null = null;
  for (const [name, v] of now_) {
    const before = then_.get(name) ?? 0;
    const diff = v - before;
    if (diff >= 4000 && (before === 0 || diff / before >= 0.4) && (!jump || diff > jump.diff)) jump = { name, diff, pct: before ? Math.round((diff / before) * 100) : 100 };
  }
  if (jump) out.push({ id: 'cat-jump', tone: 'warn', icon: 'flame', title: `${jump.name} is up ${$(jump.diff)}`, body: `That's more than last month at this point. Worth a look if it surprises you.`, to: '/transactions' });

  // Budgets
  const b = budgetSummary(db, userId, now.slice(0, 7));
  const daysLeft = diffDays(monthEnd(now), now) + 1;
  for (const i of b.items) {
    if (i.available <= 0) continue;
    const ratio = i.spent / i.available;
    if (ratio >= 1) out.push({ id: `over-${i.category_id}`, tone: 'bad', icon: 'alert-triangle', title: `${i.name} is over budget`, body: `${$(i.spent - i.available)} over your ${$(i.available)} limit with ${daysLeft} days left.`, to: '/budgets' });
    else if (ratio >= 0.85 && daysLeft > 7) out.push({ id: `near-${i.category_id}`, tone: 'warn', icon: 'gauge', title: `${i.name} is at ${Math.round(ratio * 100)}% of budget`, body: `${$(i.available - i.spent)} left and ${daysLeft} days to go.`, to: '/budgets' });
  }

  // Unusual or duplicate charges (recent)
  const recent = all<any>(db, `select t.id, t.merchant, t.amount, t.date, t.account_id from ${TX_FROM} where ${TX_OK} and t.date >= ? and ${KIND}='expense' order by t.date desc`, userId, addDays(now, -14));
  let unusual = 0;
  for (const t of recent) {
    if (unusual >= 2) break;
    const hist = get<{ n: number; avg: number | null }>(db, `select count(*) n, avg(-amount) avg from transactions where user_id=? and merchant=? and amount<0 and date < ? and date >= ?`, userId, t.merchant, addDays(now, -14), addDays(now, -120));
    if (hist && hist.n >= 3 && hist.avg && -t.amount > hist.avg * 2.5 && -t.amount > 5000) {
      out.push({ id: `odd-${t.id}`, tone: 'info', icon: 'search', title: `Bigger than usual at ${t.merchant}`, body: `${$(t.amount)} on ${t.date}. You normally spend about ${$(hist.avg)} there.`, to: '/transactions' });
      unusual++;
    }
  }
  const seen = new Set<string>();
  for (const t of recent) {
    const k = `${t.merchant}|${t.amount}|${t.account_id}`;
    const twin = recent.find((u) => u.id !== t.id && `${u.merchant}|${u.amount}|${u.account_id}` === k && Math.abs(diffDays(u.date, t.date)) <= 3);
    if (twin && !seen.has(k) && -t.amount >= 500) {
      seen.add(k);
      out.push({ id: `dup-${t.id}`, tone: 'warn', icon: 'copy', title: `Possible double charge at ${t.merchant}`, body: `Two ${$(t.amount)} charges within a few days. Check that both are real.`, to: '/transactions' });
      break;
    }
  }

  // Subscriptions
  const subs = all<any>(db, `select name, amount, prev_amount, frequency from recurring where user_id=? and status='active' and kind='subscription'`, userId);
  for (const s of subs) {
    if (s.prev_amount && Math.abs(s.amount) > Math.abs(s.prev_amount)) {
      out.push({ id: `price-${s.name}`, tone: 'warn', icon: 'receipt', title: `${s.name} got more expensive`, body: `Now ${$(s.amount)}, up from ${$(s.prev_amount)}.`, to: '/recurring' });
    }
  }
  if (subs.length >= 2) {
    const monthly = subs.reduce((t, s) => t - monthlyEquivalent(s.amount, s.frequency), 0);
    out.push({ id: 'subs', tone: 'info', icon: 'repeat', title: `${subs.length} subscriptions cost ${$(monthly)} a month`, body: `That's ${$(monthly * 12)} a year. Cancel anything you don't use.`, to: '/recurring' });
  }

  // Income and savings
  const inc = income(mStart, now);
  if (inc > 0 && dom >= 5) {
    const net = inc - spentNow, rate = net / inc;
    if (net < 0) out.push({ id: 'burn', tone: 'bad', icon: 'alert-triangle', title: `You've spent ${$(net)} more than you earned this month`, body: `Income ${$(inc)}, spending ${$(spentNow)}.`, to: '/reports' });
    else if (rate >= 0.2) out.push({ id: 'save', tone: 'good', icon: 'sparkles', title: `You're saving ${Math.round(rate * 100)}% of your income`, body: `${$(net)} left over so far this month.`, to: '/reports' });
  }

  // No-spend days
  const spendDays = get<{ n: number }>(db, `select count(distinct t.date) n from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='expense'`, userId, mStart, now)?.n ?? 0;
  const noSpend = dom - spendDays;
  if (dom >= 7 && noSpend >= 4 && spentNow > 0) out.push({ id: 'nospend', tone: 'good', icon: 'leaf', title: `${noSpend} no-spend days this month`, body: `Days you didn't spend anything add up.` });

  // Goals that are off pace
  const goals = all<any>(db, `select * from goals where user_id=? and archived=0 and target_date is not null and saved < target`, userId);
  for (const g of goals.slice(0, 6)) {
    const start = g.created_at.slice(0, 10), total = diffDays(g.target_date, start);
    if (total < 30) continue;
    const expected = Math.min(1, Math.max(0, diffDays(now, start) / total)), actual = g.saved / g.target;
    if (actual + 0.15 < expected) out.push({ id: `goal-${g.id}`, tone: 'warn', icon: 'target', title: `${g.name} is behind schedule`, body: `${Math.round(actual * 100)}% saved, and you'd want about ${Math.round(expected * 100)}% by now.`, to: '/goals' });
  }

  // Bills this week
  const week = upcoming(db, userId, 7).filter((u) => u.kind !== 'income');
  if (week.length) out.push({ id: 'week-bills', tone: 'info', icon: 'calendar', title: `${$(week.reduce((s, u) => s + u.amount, 0))} in bills this week`, body: `${week.length} ${week.length === 1 ? 'bill' : 'bills'}: ${week.slice(0, 3).map((u) => u.name).join(', ')}${week.length > 3 ? '…' : ''}.`, to: '/recurring' });

  // Housekeeping
  const unc = get<{ n: number }>(db, `select count(*) n from ${TX_FROM} where ${TX_OK} and t.category_id is null and t.date >= ? and t.amount < 0`, userId, addDays(now, -30))?.n ?? 0;
  if (unc >= 5) out.push({ id: 'uncat', tone: 'info', icon: 'tag', title: `${unc} recent transactions have no category`, body: 'Sorting them makes budgets and reports accurate.', to: '/transactions' });
  const review = get<{ n: number }>(db, `select count(*) n from transactions where user_id=? and needs_review=1`, userId)?.n ?? 0;
  if (review) out.push({ id: 'review', tone: 'info', icon: 'inbox', title: `${review} captured ${review === 1 ? 'transaction needs' : 'transactions need'} a look`, body: 'Confirm the category and it drops off the list.', to: '/transactions?review=1' });

  // Cash running low
  const f = forecast(db, userId, 45);
  if (f.has_cash && f.low && f.low.balance < 0) out.push({ id: 'cash-low', tone: 'bad', icon: 'alert-triangle', title: 'Your cash could run out', body: `At your current pace you'd dip below zero around ${f.low.date}. Move money in or trim spending before then.`, to: '/forecast' });

  const order = { bad: 0, warn: 1, info: 2, good: 3 } as const;
  return out.sort((a, b2) => order[a.tone] - order[b2.tone]);
}
