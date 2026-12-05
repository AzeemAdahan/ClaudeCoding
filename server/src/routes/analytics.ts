import { Router } from 'express';
import { all, get } from '../db.js';
import { uid } from '../auth.js';
import { addDays, addMonths, diffDays, fmtDate, HttpError, monthKey, monthsBetween, monthStart, parseDate, previousRange, resolveRange, today } from '../util.js';
import { KIND, TX_FROM, TX_OK } from '../sql.js';
import { monthlyEquivalent, recurringTotals, upcoming } from '../recurring.js';
import { buildInsights } from '../insights.js';
import { forecast } from '../forecast.js';
import type { Ctx } from '../sync.js';
import type { DB } from '../db.js';

function range(db: DB, userId: number, q: any) {
  const r = resolveRange(q.range, today(), q.from, q.to);
  if (r.key === 'all') {
    const min = get<{ d: string | null }>(db, 'select min(date) d from transactions where user_id=?', userId)?.d;
    r.from = min ? monthStart(min) : monthStart(today());
  }
  return r;
}

function totals(db: DB, userId: number, from: string, to: string) {
  const row = get<any>(db, `
    select coalesce(sum(case when ${KIND}='income' then t.amount end),0) income,
           coalesce(sum(case when ${KIND}='expense' then -t.amount end),0) spending,
           count(*) n
    from ${TX_FROM} where ${TX_OK} and t.date between ? and ?`, userId, from, to);
  const net = row.income - row.spending;
  return { income: row.income as number, spending: row.spending as number, net, savings_rate: row.income > 0 ? net / row.income : null, count: row.n as number };
}

function monthly(db: DB, userId: number, from: string, to: string, extra = '', ...p: any[]) {
  const rows = all<{ m: string; income: number; spending: number }>(db, `
    select substr(t.date,1,7) m,
           coalesce(sum(case when ${KIND}='income' then t.amount end),0) income,
           coalesce(sum(case when ${KIND}='expense' then -t.amount end),0) spending
    from ${TX_FROM} where ${TX_OK} and t.date between ? and ? ${extra} group by m`, userId, from, to, ...p);
  const by = new Map(rows.map((r) => [r.m, r]));
  return monthsBetween(from, to).map((m) => ({ month: m, income: by.get(m)?.income ?? 0, spending: by.get(m)?.spending ?? 0, net: (by.get(m)?.income ?? 0) - (by.get(m)?.spending ?? 0) }));
}

function spendingByCategory(db: DB, userId: number, from: string, to: string) {
  return all<any>(db, `
    select t.category_id, coalesce(c.name,'Uncategorized') name, coalesce(c.color,'#8b95a7') color, coalesce(c.icon,'circle-help') icon, -sum(t.amount) amount, count(*) count
    from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='expense'
    group by t.category_id having -sum(t.amount) > 0 order by amount desc`, userId, from, to);
}

export function netWorth(db: DB, userId: number, from: string, to: string) {
  const accts = all<any>(db, `select * from accounts where user_id=? and in_networth=1 and is_hidden=0`, userId);
  const earliest = get<{ d: string | null }>(db, 'select min(date) d from transactions where user_id=?', userId)?.d;
  const startDate = earliest && earliest > from ? earliest : from;
  const days = Math.max(1, diffDays(to, startDate));
  const step = Math.max(1, Math.ceil(days / 60));
  const dates: string[] = [];
  for (let d = startDate; d < to; d = addDays(d, step)) dates.push(d);
  dates.push(to);

  const series = new Array(dates.length).fill(0);
  for (const a of accts) {
    const cashLike = ['checking', 'savings', 'credit', 'cash'].includes(a.type);
    if (cashLike) {
      const txs = all<{ date: string; amount: number }>(db, 'select date, amount from transactions where account_id=? order by date desc', a.id);
      if (txs.length) {
        let i = 0, after = 0; // after = sum of amounts dated after d
        const rev = [...dates].reverse();
        rev.forEach((d, k) => {
          while (i < txs.length && txs[i].date > d) { after += txs[i].amount; i++; }
          series[dates.length - 1 - k] += a.balance - after;
        });
        continue;
      }
    }
    const snaps = all<{ date: string; balance: number }>(db, 'select date, balance from account_snapshots where account_id=? order by date', a.id);
    dates.forEach((d, k) => {
      let v = snaps.length ? snaps[0].balance : a.balance;
      for (const s of snaps) { if (s.date <= d) v = s.balance; else break; }
      if (!snaps.length) v = a.balance;
      series[k] += v;
    });
  }
  let assets = 0, liabilities = 0;
  for (const a of accts) (a.balance >= 0 ? (assets += a.balance) : (liabilities += a.balance));
  const points = dates.map((date, i) => ({ date, value: series[i] }));
  const current = assets + liabilities;
  if (points.length) points[points.length - 1].value = current;
  return { current, assets, liabilities, points, change: points.length > 1 ? current - points[0].value : 0, start: points[0]?.value ?? current };
}

export function analyticsRouter({ db }: Ctx) {
  const r = Router();

  r.get('/summary', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, req.query);
    const prev = previousRange(rg.from, rg.to);
    res.json({ range: rg, ...totals(db, userId, rg.from, rg.to), prev: totals(db, userId, prev.from, prev.to) });
  });

  r.get('/cashflow', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, req.query);
    res.json({ range: rg, months: monthly(db, userId, rg.from, rg.to) });
  });

  r.get('/categories', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, req.query);
    const prev = previousRange(rg.from, rg.to);
    const cur = spendingByCategory(db, userId, rg.from, rg.to);
    const before = new Map(spendingByCategory(db, userId, prev.from, prev.to).map((c) => [c.category_id, c.amount]));
    const total = cur.reduce((s, c) => s + c.amount, 0);
    res.json({ range: rg, total, items: cur.map((c) => ({ ...c, pct: total ? c.amount / total : 0, prev_amount: before.get(c.category_id) ?? 0 })) });
  });

  r.get('/merchants', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, req.query);
    const limit = Math.min(50, Number(req.query.limit) || 10);
    const rows = all<any>(db, `
      select t.merchant, -sum(t.amount) amount, count(*) count, (select c2.color from categories c2 join transactions t2 on t2.category_id=c2.id where t2.user_id=t.user_id and t2.merchant=t.merchant group by c2.id order by count(*) desc limit 1) color
      from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='expense'
      group by t.merchant having -sum(t.amount) > 0 order by amount desc limit ?`, userId, rg.from, rg.to, limit);
    res.json({ range: rg, items: rows });
  });

  r.get('/income', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, req.query);
    const rows = all<any>(db, `
      select t.merchant, sum(t.amount) amount, count(*) count
      from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='income'
      group by t.merchant having sum(t.amount) > 0 order by amount desc limit 12`, userId, rg.from, rg.to);
    res.json({ range: rg, total: rows.reduce((s, x) => s + x.amount, 0), items: rows });
  });

  r.get('/pace', (req, res) => {
    const userId = uid(req);
    const now = today();
    const thisFrom = monthStart(now), lastFrom = addMonths(thisFrom, -1, 1);
    const daily = (from: string, to: string) => {
      const rows = all<{ d: string; v: number }>(db, `select t.date d, -sum(t.amount) v from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='expense' group by t.date`, userId, from, to);
      return new Map(rows.map((x) => [x.d, x.v]));
    };
    const lastTo = fmtDate(new Date(parseDate(thisFrom).getFullYear(), parseDate(thisFrom).getMonth(), 0));
    const a = daily(thisFrom, now), b = daily(lastFrom, lastTo);
    const lastDays = parseDate(lastTo).getDate();
    const thisDays = new Date(parseDate(now).getFullYear(), parseDate(now).getMonth() + 1, 0).getDate();
    const today_d = parseDate(now).getDate();
    let ca = 0, cb = 0;
    const days: { day: number; this: number | null; last: number | null }[] = [];
    for (let d = 1; d <= Math.max(thisDays, lastDays); d++) {
      const key = (base: string) => addDays(base, d - 1);
      if (d <= lastDays) cb += b.get(key(lastFrom)) ?? 0;
      if (d <= today_d) ca += a.get(key(thisFrom)) ?? 0;
      days.push({ day: d, this: d <= today_d ? ca : null, last: d <= lastDays ? cb : null });
    }
    const lastAtToday = days[Math.min(today_d, lastDays) - 1]?.last ?? 0;
    res.json({ days, thisTotal: ca, lastTotal: cb, lastAtToday, today: today_d, projected: Math.round(ca + Math.max(0, cb - lastAtToday)) });
  });

  r.get('/category-trend', (req, res) => {
    const userId = uid(req);
    const cid = Number(req.query.category_id);
    if (!cid) throw new HttpError(400, 'category_id required');
    const rg = range(db, userId, { range: req.query.range || 'last_12m' });
    const cat = get<any>(db, 'select id, name, color, kind from categories where id=? and user_id=?', cid, userId);
    if (!cat) throw new HttpError(404, 'Category not found');
    const rows = all<{ m: string; v: number }>(db, `select substr(t.date,1,7) m, ${cat.kind === 'income' ? 'sum(t.amount)' : '-sum(t.amount)'} v from ${TX_FROM} where ${TX_OK} and t.category_id=? and t.date between ? and ? group by m`, userId, cid, rg.from, rg.to);
    const by = new Map(rows.map((x) => [x.m, x.v]));
    const months = monthsBetween(rg.from, rg.to).map((m) => ({ month: m, value: by.get(m) ?? 0 }));
    res.json({ category: cat, months, average: months.length ? Math.round(months.reduce((s, m) => s + m.value, 0) / months.length) : 0 });
  });

  r.get('/networth', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, { range: req.query.range || 'last_12m' });
    res.json({ range: rg, ...netWorth(db, userId, rg.from, today()) });
  });

  /** Income sources -> Income -> spending categories (+ saved). Shaped for a Sankey. */
  r.get('/flow', (req, res) => {
    const userId = uid(req);
    const rg = range(db, userId, req.query);
    const inc = all<any>(db, `
      select coalesce(c.name,'Other income') name, coalesce(c.color,'#12a150') color, sum(t.amount) amount
      from ${TX_FROM} where ${TX_OK} and t.date between ? and ? and ${KIND}='income' group by t.category_id having sum(t.amount) > 0 order by amount desc`, userId, rg.from, rg.to);
    const spend = spendingByCategory(db, userId, rg.from, rg.to);
    const totalIn = inc.reduce((s, x) => s + x.amount, 0), totalOut = spend.reduce((s, x) => s + x.amount, 0);

    const top = spend.slice(0, 8);
    const rest = spend.slice(8).reduce((s, x) => s + x.amount, 0);
    const nodes: { name: string; color: string; side: 'in' | 'mid' | 'out' }[] = [];
    const links: { source: number; target: number; value: number }[] = [];
    const node = (name: string, color: string, side: 'in' | 'mid' | 'out') => (nodes.push({ name, color, side }), nodes.length - 1);

    const deficit = Math.max(0, totalOut - totalIn);
    const incNodes = inc.map((x) => ({ i: node(x.name, x.color, 'in'), v: x.amount }));
    if (deficit > 0) incNodes.push({ i: node('From savings', '#8b95a7', 'in'), v: deficit });
    const mid = node('Income', '#5b7a99', 'mid');
    incNodes.forEach((x) => links.push({ source: x.i, target: mid, value: x.v / 100 }));
    for (const s of top) links.push({ source: mid, target: node(s.name, s.color, 'out'), value: s.amount / 100 });
    if (rest > 0) links.push({ source: mid, target: node('Everything else', '#8b95a7', 'out'), value: rest / 100 });
    const saved = totalIn - totalOut;
    if (saved > 0) links.push({ source: mid, target: node('Saved', '#12a150', 'out'), value: saved / 100 });
    res.json({ range: rg, totalIn, totalOut, saved, nodes, links: links.filter((l) => l.value > 0) });
  });

  /** Single-number tiles for the dashboard "Stat" widget. */
  r.get('/stat', (req, res) => {
    const userId = uid(req);
    const metric = String(req.query.metric || 'spending');
    const rg = range(db, userId, req.query);
    const prev = previousRange(rg.from, rg.to);
    const now = today();
    const m12 = monthly(db, userId, addMonths(monthStart(now), -11), now);
    const cur = totals(db, userId, rg.from, rg.to), before = totals(db, userId, prev.from, prev.to);

    switch (metric) {
      case 'net_worth': {
        const nw = netWorth(db, userId, rg.from < addMonths(now, -12) ? rg.from : addDays(now, -90), now);
        return res.json({ value: nw.current, prev: nw.start, format: 'money', spark: nw.points.map((p) => p.value), good: 'up', label: 'Net worth', sub: 'change over period' });
      }
      case 'income': return res.json({ value: cur.income, prev: before.income, format: 'money', spark: m12.map((m) => m.income), good: 'up', label: 'Income' });
      case 'spending': return res.json({ value: cur.spending, prev: before.spending, format: 'money', spark: m12.map((m) => m.spending), good: 'down', label: 'Spending' });
      case 'net': return res.json({ value: cur.net, prev: before.net, format: 'money', spark: m12.map((m) => m.net), good: 'up', label: 'Net cash flow' });
      case 'savings_rate': return res.json({ value: cur.savings_rate ?? 0, prev: before.savings_rate ?? 0, format: 'percent', spark: m12.map((m) => (m.income > 0 ? m.net / m.income : 0)), good: 'up', label: 'Savings rate' });
      case 'bills_monthly': return res.json({ value: recurringTotals(db, userId).bills, prev: null, format: 'money', spark: [], good: 'down', label: 'Bills per month' });
      case 'subscriptions_monthly': return res.json({ value: recurringTotals(db, userId).subscriptions, prev: null, format: 'money', spark: [], good: 'down', label: 'Subscriptions per month' });
      case 'upcoming_7d': {
        const list = upcoming(db, userId, 7).filter((u) => u.amount < 0);
        return res.json({ value: -list.reduce((s, u) => s + u.amount, 0), prev: null, format: 'money', spark: [], good: 'down', label: 'Due in 7 days', sub: `${list.length} payment${list.length === 1 ? '' : 's'}` });
      }
      case 'avg_daily': {
        const days = Math.max(1, diffDays(rg.to < now ? rg.to : now, rg.from) + 1);
        const pd = Math.max(1, diffDays(prev.to, prev.from) + 1);
        return res.json({ value: Math.round(cur.spending / days), prev: Math.round(before.spending / pd), format: 'money', spark: [], good: 'down', label: 'Avg. daily spend' });
      }
      default: throw new HttpError(400, 'Unknown metric');
    }
  });

  r.get('/recurring-summary', (req, res) => {
    const userId = uid(req);
    const rows = all<any>(db, `select amount, frequency, kind from recurring where user_id=? and status='active'`, userId);
    res.json({ ...recurringTotals(db, userId), count: rows.length, yearly: rows.filter((x) => x.kind !== 'income').reduce((s, x) => s - monthlyEquivalent(x.amount, x.frequency) * 12, 0) });
  });

  r.get('/insights', (req, res) => res.json(buildInsights(db, uid(req))));

  r.get('/forecast', (req, res) => res.json(forecast(db, uid(req), Math.min(180, Math.max(7, Number(req.query.days) || 60)))));

  r.get('/months', (_req, res) => res.json({ now: today(), month: monthKey(today()) }));

  return r;
}
