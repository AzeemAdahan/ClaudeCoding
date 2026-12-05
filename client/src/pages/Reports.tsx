import { useState } from 'react';
import { useShowIncome } from '../lib/store';
import { useApi, useCategories } from '../lib/hooks';
import { money, pct, RANGES, rangeLabel } from '../lib/format';
import type { CategorySpend, Summary } from '../lib/types';
import { Card, Delta, PageHeader, RangeSelect, SectionTitle, Select, Skeleton, cx } from '../components/ui';
import { Icon } from '../lib/icons';
import { Defer } from '../components/Defer';
import { CashFlowWidget, CategoryTrendWidget, IncomeSourcesWidget, MoneyFlowWidget, TopMerchantsWidget } from '../widgets/widgets';

export function Reports() {
  const showIncome = useShowIncome();
  const [range, setRange] = useState('last_90');
  const [trendCat, setTrendCat] = useState<number | undefined>();
  const { data: s } = useApi<Summary>('/analytics/summary', { range });
  const { data: cats } = useApi<{ total: number; items: CategorySpend[] }>('/analytics/categories', { range });
  const { data: all } = useCategories();
  const months = range === 'this_month' || range === 'last_month' || range === 'last_30' ? 'last_6m' : range === 'last_90' ? 'last_6m' : range;
  const trendId = trendCat ?? cats?.items[0]?.category_id ?? undefined;

  return (
    <div>
      <PageHeader title="Reports" sub={showIncome ? "See where your money comes from and where it goes." : "See where your money goes."} actions={<RangeSelect value={range} onChange={setRange} options={RANGES} />} />

      <div className={cx('grid gap-3 sm:gap-4 mb-6', showIncome ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1')}>
        {!s ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />) : [
          { l: 'Income', v: money(s.income, { whole: true }), now: s.income, prev: s.prev.income, good: 'up' as const },
          { l: 'Spending', v: money(s.spending, { whole: true }), now: s.spending, prev: s.prev.spending, good: 'down' as const },
          { l: 'Net cash flow', v: money(s.net, { whole: true, sign: true }), now: s.net, prev: s.prev.net, good: 'up' as const },
          { l: 'Savings rate', v: s.savings_rate == null ? '—' : pct(s.savings_rate, 1), now: s.savings_rate ?? 0, prev: s.prev.savings_rate ?? 0, good: 'up' as const, f: 'percent' as const },
        ].filter((x) => showIncome || ['Spending'].includes(x.l)).map((x, i) => (
          <Card key={x.l} className="anim-up" style={{ animationDelay: `${i * 40}ms` }}>
            <p className="text-[13px] text-muted font-medium">{x.l}</p>
            <p className={cx('text-[22px] sm:text-[26px] font-semibold tracking-tight num mt-1.5', x.l === 'Net cash flow' && (s.net >= 0 ? 'text-pos' : 'text-neg'))}>{x.v}</p>
            <div className="mt-1 flex items-center gap-2"><Delta now={x.now} prev={x.prev} good={x.good} format={x.f ?? 'money'} /><span className="text-xs text-subtle">vs. before</span></div>
          </Card>
        ))}
      </div>

      <div className="space-y-4">
        <Card><SectionTitle title={showIncome ? 'Income vs. spending' : 'Spending by month'} sub={rangeLabel(months)} /><CashFlowWidget config={{ range: months }} /></Card>
        {showIncome && <Card><SectionTitle title="Where your money goes" sub="Income on the left, spending on the right" /><Defer minHeight={300}><MoneyFlowWidget config={{ range }} /></Defer></Card>}

        <Card>
          <SectionTitle title="Spending by category" sub={cats ? `${money(cats.total, { whole: true })} total` : undefined} />
          {!cats ? <Skeleton className="h-64" /> : cats.items.length === 0 ? <p className="text-sm text-muted py-6 text-center">No spending in this period.</p> : (
            <div className="overflow-x-auto -mx-1">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11.5px] uppercase tracking-wide text-subtle"><th className="font-semibold py-2 px-1">Category</th><th className="font-semibold py-2 px-1 w-[34%] hidden sm:table-cell">Share</th><th className="font-semibold py-2 px-1 text-right">Spent</th><th className="font-semibold py-2 px-1 text-right">Change</th></tr></thead>
                <tbody>
                  {cats.items.map((c) => (
                    <tr key={c.category_id ?? 'none'} className="border-t border-line">
                      <td className="py-2.5 px-1"><span className="flex items-center gap-2.5 font-medium"><span className="size-7 rounded-lg grid place-items-center text-white shrink-0" style={{ background: c.color }}><Icon name={c.icon} size={14} /></span>{c.name}</span></td>
                      <td className="py-2.5 px-1 hidden sm:table-cell"><div className="flex items-center gap-2"><div className="h-2 flex-1 rounded-full bg-surface-2 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${c.pct * 100}%`, background: c.color }} /></div><span className="num text-xs text-muted w-9 text-right">{pct(c.pct)}</span></div></td>
                      <td className="py-2.5 px-1 text-right num font-medium">{money(c.amount, { whole: true })}</td>
                      <td className="py-2.5 px-1 text-right">{c.prev_amount ? <Delta now={c.amount} prev={c.prev_amount} good="down" /> : <span className="text-xs text-subtle">new</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card><SectionTitle title="Top merchants" /><Defer><TopMerchantsWidget config={{ range, limit: 8 }} /></Defer></Card>
          {showIncome && <Card><SectionTitle title="Income sources" /><Defer><IncomeSourcesWidget config={{ range }} /></Defer></Card>}
        </div>

        <Card>
          <SectionTitle title="Category over time" action={<Select compact className="w-auto min-w-40" value={trendId ?? ''} onChange={(e) => setTrendCat(Number(e.target.value))} aria-label="Category">{(all ?? []).filter((c) => c.kind !== 'transfer').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>} />
          <Defer minHeight={240}><CategoryTrendWidget config={{ category_id: trendId, range: 'last_12m' }} /></Defer>
        </Card>
      </div>
    </div>
  );
}
