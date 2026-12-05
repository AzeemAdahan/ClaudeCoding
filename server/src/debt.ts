export interface Debt { id: number; name: string; balance: number; apr: number; min_payment: number }
export type Strategy = 'avalanche' | 'snowball';

export interface PayoffResult {
  months: number; total_interest: number; total_paid: number; payoff_months: Record<number, number>; interest_by_debt: Record<number, number>;
  series: { month: number; balance: number }[]; capped: boolean;
}

/**
 * Simulate paying off debts month by month. Every month each debt gets at least its minimum; whatever is left of
 * (sum of minimums + extra) goes to the target debt. Avalanche targets the highest APR, snowball the smallest balance.
 * Money is in cents; balances are positive amounts owed.
 */
export function simulatePayoff(debts: Debt[], extra: number, strategy: Strategy, maxMonths = 600): PayoffResult {
  const live = debts.filter((d) => d.balance > 0).map((d) => ({ ...d }));
  const budget = live.reduce((s, d) => s + d.min_payment, 0) + Math.max(0, extra);
  const payoff: Record<number, number> = {}, interestBy: Record<number, number> = {};
  live.forEach((d) => { interestBy[d.id] = 0; });
  const series = [{ month: 0, balance: live.reduce((s, d) => s + d.balance, 0) }];
  let totalInterest = 0, totalPaid = 0, month = 0;

  while (live.some((d) => d.balance > 0) && month < maxMonths) {
    month++;
    for (const d of live) {
      if (d.balance <= 0) continue;
      const i = Math.round(d.balance * (d.apr / 100 / 12));
      d.balance += i; interestBy[d.id] += i; totalInterest += i;
    }
    let pool = budget;
    // Minimums first
    for (const d of live) {
      if (d.balance <= 0) continue;
      const pay = Math.min(d.balance, d.min_payment, pool);
      d.balance -= pay; pool -= pay; totalPaid += pay;
      if (d.balance <= 0) payoff[d.id] ??= month;
    }
    // Then the target
    const order = [...live].filter((d) => d.balance > 0).sort((a, b) => (strategy === 'avalanche' ? b.apr - a.apr || a.balance - b.balance : a.balance - b.balance));
    for (const d of order) {
      if (pool <= 0) break;
      const pay = Math.min(d.balance, pool);
      d.balance -= pay; pool -= pay; totalPaid += pay;
      if (d.balance <= 0) payoff[d.id] ??= month;
    }
    series.push({ month, balance: live.reduce((s, d) => s + Math.max(0, d.balance), 0) });
    // A budget that can't even cover interest never finishes.
    if (month > 1 && series[month].balance >= series[month - 1].balance && pool >= 0 && budget === 0) break;
  }
  const capped = live.some((d) => d.balance > 0);
  return { months: month, total_interest: totalInterest, total_paid: totalPaid, payoff_months: payoff, interest_by_debt: interestBy, series, capped };
}
