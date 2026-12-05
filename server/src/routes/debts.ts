import { Router } from 'express';
import { all } from '../db.js';
import { uid } from '../auth.js';
import { addMonths, monthStart, today } from '../util.js';
import { simulatePayoff, type Debt, type Strategy } from '../debt.js';
import type { Ctx } from '../sync.js';

export function debtsRouter({ db }: Ctx) {
  const r = Router();

  r.get('/', (req, res) => {
    const strategy: Strategy = req.query.strategy === 'snowball' ? 'snowball' : 'avalanche';
    const extra = Math.max(0, Math.round(Number(req.query.extra) || 0));
    const rows = all<any>(db, `select id, name, type, balance, apr, min_payment from accounts where user_id=? and is_hidden=0 and type in ('credit','loan') and balance < 0 order by balance`, uid(req));
    const debts: (Debt & { type: string })[] = rows.map((a) => ({ id: a.id, name: a.name, type: a.type, balance: -a.balance, apr: a.apr, min_payment: a.min_payment }));
    const date = (m: number) => addMonths(monthStart(today()), m, 1);
    const plan = simulatePayoff(debts, extra, strategy);
    const baseline = simulatePayoff(debts, 0, strategy);
    const other = simulatePayoff(debts, extra, strategy === 'avalanche' ? 'snowball' : 'avalanche');
    const order = debts
      .map((d) => ({ id: d.id, name: d.name, month: plan.payoff_months[d.id] ?? null, date: plan.payoff_months[d.id] ? date(plan.payoff_months[d.id]) : null, interest: plan.interest_by_debt[d.id] ?? 0 }))
      .sort((a, b) => (a.month ?? 1e9) - (b.month ?? 1e9));
    const total = debts.reduce((s, d) => s + d.balance, 0), mins = debts.reduce((s, d) => s + d.min_payment, 0);
    res.json({
      debts, total, minimums: mins, strategy, extra,
      plan: { ...plan, payoff_date: plan.months && !plan.capped ? date(plan.months) : null, order, series: plan.series.filter((_, i) => i % Math.max(1, Math.ceil(plan.months / 60)) === 0 || i === plan.months) },
      baseline: { months: baseline.months, total_interest: baseline.total_interest, capped: baseline.capped },
      other: { strategy: strategy === 'avalanche' ? 'snowball' : 'avalanche', months: other.months, total_interest: other.total_interest, capped: other.capped },
    });
  });

  return r;
}
