import { Link } from 'react-router-dom';
import { useShowIncome } from '../lib/store';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Sankey, Tooltip, XAxis, YAxis, Layer } from 'recharts';
import { ArrowRight, Repeat, TrendingDown, TrendingUp } from 'lucide-react';
import { useApi, useBudgets, useGoals, useRecurring, useUpcoming, useAccounts, usePlan, useInsights, useForecast } from '../lib/hooks';
import { dueIn, fmtDate, fmtMonth, money, moneyWhole, pct, FREQ_LABEL, rangeLabel } from '../lib/format';
import type { AccountsResponse, CategorySpend, NetWorthData, Tx, TxList } from '../lib/types';
import { Icon } from '../lib/icons';
import { Avatar, Badge, Delta, EmptyState, Progress, Skeleton, cx } from '../components/ui';
import { AXIS, BarList, GRID, Legend, TipBox, compactTick } from '../components/charts';
import { STAT_METRICS } from './registry';

export interface WidgetProps { config: Record<string, any> }

const Loading = ({ h = 'h-48' }: { h?: string }) => <Skeleton className={cx('w-full', h)} />;
const CHART_H = 232;

/* ---------------- Key number ---------------- */
export function StatWidget({ config }: WidgetProps) {
  const metric = config.metric || 'spending';
  const { data } = useApi<any>('/analytics/stat', { metric, range: config.range || 'this_month' });
  const label = STAT_METRICS.find((m) => m.key === metric)?.label ?? 'Metric';
  const periodic = ['income', 'spending', 'net', 'savings_rate', 'avg_daily'].includes(metric);
  if (!data) return <div className="space-y-3"><Skeleton className="h-4 w-24" /><Skeleton className="h-9 w-36" /><Skeleton className="h-4 w-20" /></div>;
  const value = data.format === 'percent' ? pct(data.value, 1) : money(data.value, { whole: Math.abs(data.value) >= 1000000 });
  const spark = (data.spark as number[]).map((v, i) => ({ i, v }));
  const sub = metric === 'net_worth' ? 'vs. start of period' : periodic ? `vs. previous ${data.format === 'percent' ? 'period' : 'period'}` : data.sub;
  return (
    <div className="flex flex-col h-full justify-between gap-3">
      <div>
        <p className="text-[13px] font-medium text-muted">{label}{periodic && <span className="text-subtle font-normal"> · {rangeLabel(config.range || 'this_month')}</span>}</p>
        <p className="text-[28px] leading-9 font-semibold tracking-tight num mt-1.5">{value}</p>
        <div className="flex items-center gap-2 mt-1 min-h-5">
          {data.prev != null && <Delta now={data.value} prev={data.prev} good={data.good} format={data.format} />}
          {sub && <span className="text-xs text-subtle">{sub}</span>}
        </div>
      </div>
      {spark.length > 2 && (
        <div className="h-10 -mx-1 -mb-1" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={spark} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
              <defs><linearGradient id={`sp-${metric}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--s1)" stopOpacity=".28" /><stop offset="1" stopColor="var(--s1)" stopOpacity="0" /></linearGradient></defs>
              <YAxis hide domain={['dataMin', 'dataMax']} />
              <Area type="monotone" dataKey="v" stroke="var(--s1)" strokeWidth={2} fill={`url(#sp-${metric})`} isAnimationActive={false} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/* ---------------- Net worth ---------------- */
export function NetWorthWidget({ config }: WidgetProps) {
  const { data } = useApi<NetWorthData>('/analytics/networth', { range: config.range || 'last_12m' });
  if (!data) return <Loading h="h-64" />;
  const up = data.change >= 0;
  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1 mb-3">
        <p className="text-3xl font-semibold tracking-tight num">{money(data.current)}</p>
        <p className={cx('text-sm font-medium pb-1 inline-flex items-center gap-1', up ? 'text-pos' : 'text-neg')}>{up ? <TrendingUp size={15} /> : <TrendingDown size={15} />}{money(data.change, { sign: true, whole: true })} <span className="text-subtle font-normal">over {rangeLabel(config.range || 'last_12m').toLowerCase()}</span></p>
        <p className="text-xs text-muted pb-1.5 sm:ml-auto">Assets {money(data.assets, { whole: true })} · Debts {money(data.liabilities, { whole: true })}</p>
      </div>
      <div style={{ height: CHART_H }}>
        <ResponsiveContainer>
          <AreaChart data={data.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs><linearGradient id="nw" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--s1)" stopOpacity=".3" /><stop offset="1" stopColor="var(--s1)" stopOpacity="0" /></linearGradient></defs>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="date" {...AXIS} tickFormatter={(d: string) => fmtMonth(d.slice(0, 7))} minTickGap={48} />
            <YAxis {...AXIS} width={52} tickFormatter={compactTick} domain={['auto', 'auto']} />
            <Tooltip cursor={{ stroke: 'var(--subtle)', strokeDasharray: '3 3' }} content={({ active, payload }) => active && payload?.length ? <TipBox title={fmtDate(payload[0].payload.date, { year: true })} rows={[{ label: 'Net worth', value: money(payload[0].payload.value), color: 'var(--s1)' }]} /> : null} />
            <Area type="monotone" dataKey="value" stroke="var(--s1)" strokeWidth={2.5} fill="url(#nw)" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface-ring)', fill: 'var(--s1)' }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------- Income vs spending ---------------- */
export function CashFlowWidget({ config }: WidgetProps) {
  const showIncome = useShowIncome();
  const { data } = useApi<{ months: { month: string; income: number; spending: number; net: number }[] }>('/analytics/cashflow', { range: config.range || 'last_6m' });
  if (!data) return <Loading h="h-64" />;
  const tin = data.months.reduce((s, m) => s + m.income, 0), tout = data.months.reduce((s, m) => s + m.spending, 0);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        {showIncome ? <Legend items={[{ label: 'Income', color: 'var(--s1)' }, { label: 'Spending', color: 'var(--s2)' }]} /> : <Legend items={[{ label: 'Spending', color: 'var(--s2)' }]} />}
        {showIncome ? <p className="text-[13px] text-muted">Net <span className={cx('num font-semibold', tin - tout >= 0 ? 'text-pos' : 'text-neg')}>{money(tin - tout, { sign: true, whole: true })}</span></p> : <p className="text-[13px] text-muted">Total <span className="num font-semibold text-ink">{money(tout, { whole: true })}</span></p>}
      </div>
      <div style={{ height: CHART_H }}>
        <ResponsiveContainer>
          <BarChart data={data.months} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid {...GRID} />
            <XAxis dataKey="month" {...AXIS} tickFormatter={(m: string) => fmtMonth(m)} />
            <YAxis {...AXIS} width={52} tickFormatter={compactTick} />
            <Tooltip cursor={{ fill: 'var(--surface-2)', opacity: 0.6 }} content={({ active, payload }) => active && payload?.length ? (
              <TipBox title={fmtMonth(payload[0].payload.month, true)} rows={[
                ...(showIncome ? [{ label: 'Income', value: money(payload[0].payload.income, { whole: true }), color: 'var(--s1)' }] : []),
                { label: 'Spending', value: money(payload[0].payload.spending, { whole: true }), color: 'var(--s2)' },
                ...(showIncome ? [{ label: 'Net', value: money(payload[0].payload.net, { sign: true, whole: true }) }] : [])]} />) : null} />
            {showIncome && <Bar dataKey="income" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={28} stroke="var(--surface-ring)" strokeWidth={0} />}
            <Bar dataKey="spending" fill="var(--s2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------- Spending by category ---------------- */
export function SpendingByCategoryWidget({ config }: WidgetProps) {
  const { data } = useApi<{ total: number; items: CategorySpend[] }>('/analytics/categories', { range: config.range || 'this_month' });
  if (!data) return <Loading h="h-72" />;
  if (!data.items.length) return <EmptyState icon={<Icon name="shopping-bag" />} title="No spending yet" body="Spending will appear here once transactions come in." />;
  const top = data.items.slice(0, 6);
  const rest = data.items.slice(6).reduce((s, c) => s + c.amount, 0);
  const slices = [...top.map((c) => ({ name: c.name, value: c.amount, color: c.color })), ...(rest > 0 ? [{ name: 'Everything else', value: rest, color: '#8b95a7' }] : [])];
  return (
    <div>
      <div className="relative mx-auto" style={{ height: 176, width: 176 }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={2} stroke="var(--surface-ring)" strokeWidth={2} cornerRadius={4} startAngle={90} endAngle={-270}>
              {slices.map((s) => <Cell key={s.name} fill={s.color} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => active && payload?.length ? <TipBox rows={[{ label: String(payload[0].name), value: `${money(Number(payload[0].value), { whole: true })} · ${pct(Number(payload[0].value) / data.total)}`, color: (payload[0].payload as any).color }]} /> : null} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 grid place-items-center pointer-events-none"><div className="text-center"><p className="text-[11px] text-muted">Total</p><p className="text-lg font-semibold num leading-tight">{money(data.total, { whole: true })}</p></div></div>
      </div>
      <ul className="mt-4 space-y-2">
        {slices.map((s) => (
          <li key={s.name} className="flex items-center gap-2.5 text-sm">
            <i className="size-2.5 rounded-[3px] shrink-0" style={{ background: s.color }} />
            <span className="truncate flex-1">{s.name}</span>
            <span className="num text-muted text-[13px]">{pct(s.value / data.total)}</span>
            <span className="num font-medium w-20 text-right">{money(s.value, { whole: true })}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- Spending pace ---------------- */
export function SpendingPaceWidget(_: WidgetProps) {
  const { data } = useApi<{ days: { day: number; this: number | null; last: number | null }[]; thisTotal: number; lastTotal: number; lastAtToday: number; projected: number }>('/analytics/pace');
  if (!data) return <Loading h="h-64" />;
  const diff = data.thisTotal - data.lastAtToday;
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
        <div>
          <p className="text-3xl font-semibold tracking-tight num">{money(data.thisTotal, { whole: true })}</p>
          <p className="text-[13px] text-muted mt-0.5"><span className={cx('font-medium', diff > 0 ? 'text-neg' : 'text-pos')}>{money(Math.abs(diff), { whole: true })} {diff > 0 ? 'more' : 'less'}</span> than this point last month · on pace for <span className="num font-medium text-ink">{money(data.projected, { whole: true })}</span></p>
        </div>
        <Legend items={[{ label: 'This month', color: 'var(--s1)' }, { label: 'Last month', color: 'var(--subtle)', dashed: true }]} />
      </div>
      <div style={{ height: 236 }}>
        <ResponsiveContainer>
          <LineChart data={data.days} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="day" {...AXIS} interval={4} />
            <YAxis {...AXIS} width={52} tickFormatter={compactTick} />
            <Tooltip cursor={{ stroke: 'var(--subtle)', strokeDasharray: '3 3' }} content={({ active, payload }) => active && payload?.length ? (
              <TipBox title={`Day ${payload[0].payload.day}`} rows={[
                ...(payload[0].payload.this != null ? [{ label: 'This month', value: money(payload[0].payload.this, { whole: true }), color: 'var(--s1)' }] : []),
                ...(payload[0].payload.last != null ? [{ label: 'Last month', value: money(payload[0].payload.last, { whole: true }), color: 'var(--subtle)' }] : [])]} />) : null} />
            <Line type="monotone" dataKey="last" stroke="var(--subtle)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="this" stroke="var(--s1)" strokeWidth={2.5} dot={false} connectNulls={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface-ring)' }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------- Budgets ---------------- */
export function budgetTone(spent: number, amount: number): 'neg' | 'warn' | 'brand' {
  const r = amount ? spent / amount : 0;
  return r >= 1 ? 'neg' : r >= 0.85 ? 'warn' : 'brand';
}
export function BudgetProgressWidget({ config }: WidgetProps) {
  const { data } = useBudgets();
  if (!data) return <Loading h="h-56" />;
  if (!data.items.length) return <EmptyState icon={<Icon name="target" />} title="No budgets yet" body="Set monthly limits for the categories you want to watch." action={<Link to="/budgets" className="text-brand text-sm font-medium">Create a budget</Link>} />;
  const items = [...data.items].sort((a, b) => b.spent / Math.max(1, b.available) - a.spent / Math.max(1, a.available)).slice(0, config.limit || 6);
  return (
    <div>
      <p className="text-[13px] text-muted mb-4"><span className="num font-semibold text-ink text-lg">{money(data.totals.spent, { whole: true })}</span> of {money(data.totals.available, { whole: true })} budgeted</p>
      <ul className="space-y-3.5">
        {items.map((b) => {
          const tone = budgetTone(b.spent, b.available);
          const left = b.available - b.spent;
          return (
            <li key={b.id}>
              <div className="flex items-center justify-between text-sm mb-1.5 gap-3">
                <span className="flex items-center gap-2 font-medium truncate"><i className="size-2.5 rounded-[3px]" style={{ background: b.color }} />{b.name}</span>
                <span className={cx('num text-[13px] shrink-0', tone === 'neg' ? 'text-neg font-medium' : 'text-muted')}>{left >= 0 ? `${money(left, { whole: true })} left` : `${money(-left, { whole: true })} over`}</span>
              </div>
              <Progress value={b.available > 0 ? b.spent / b.available : 1} tone={tone} />
            </li>
          );
        })}
      </ul>
      <Link to="/budgets" className="mt-4 inline-flex items-center gap-1 text-[13px] text-brand font-medium">All budgets <ArrowRight size={14} /></Link>
    </div>
  );
}

/* ---------------- Upcoming bills ---------------- */
export function UpcomingBillsWidget({ config }: WidgetProps) {
  const days = config.days || 14;
  const { data } = useUpcoming(days);
  if (!data) return <Loading h="h-56" />;
  if (!data.length) return <EmptyState icon={<Icon name="receipt" />} title="Nothing due" body={`No bills or paychecks in the next ${days} days.`} />;
  const out = data.filter((d) => d.amount < 0).reduce((s, d) => s + d.amount, 0);
  return (
    <div>
      <p className="text-[13px] text-muted mb-3"><span className="num font-semibold text-ink">{money(-out, { whole: true })}</span> going out in the next {days} days</p>
      <ul className="divide-y divide-line -my-1">
        {data.slice(0, 8).map((u) => (
          <li key={u.recurring_id + u.date} className="flex items-center gap-3 py-2.5">
            <div className={cx('w-11 shrink-0 rounded-lg py-1 text-center leading-tight', u.overdue ? 'bg-neg-soft text-neg' : 'bg-surface-2')}>
              <p className="text-[10px] uppercase font-medium tracking-wide opacity-70">{fmtDate(u.date).split(' ')[0]}</p><p className="text-sm font-semibold num">{fmtDate(u.date).split(' ')[1]}</p>
            </div>
            <div className="min-w-0 flex-1"><p className="text-sm font-medium truncate">{u.name}</p><p className={cx('text-xs', u.overdue ? 'text-neg' : 'text-muted')}>{dueIn(u.date)}</p></div>
            <span className={cx('num text-sm font-medium', u.amount > 0 && 'text-pos')}>{money(u.amount, { sign: true })}</span>
          </li>
        ))}
      </ul>
      {data.length > 8 && <Link to="/recurring" className="mt-3 inline-flex items-center gap-1 text-[13px] text-brand font-medium">{data.length - 8} more <ArrowRight size={14} /></Link>}
    </div>
  );
}

/* ---------------- Subscriptions ---------------- */
export function SubscriptionsWidget({ config }: WidgetProps) {
  const { data } = useRecurring();
  if (!data) return <Loading h="h-56" />;
  const subs = data.items.filter((r) => r.kind === 'subscription' && r.status === 'active').sort((a, b) => a.monthly - b.monthly);
  if (!subs.length) return <EmptyState icon={<Repeat />} title="No subscriptions found" body="Finance Pro spots repeating charges automatically as transactions sync." />;
  return (
    <div>
      <div className="flex items-end gap-6 mb-4">
        <div><p className="text-3xl font-semibold tracking-tight num">{money(data.totals.subscriptions, { whole: true })}</p><p className="text-[13px] text-muted">per month · {money(data.totals.subscriptions * 12, { whole: true })}/yr</p></div>
        <Badge tone="brand">{subs.length} active</Badge>
      </div>
      <ul className="space-y-2.5">
        {subs.slice(0, config.limit || 6).map((s) => (
          <li key={s.id} className="flex items-center gap-3">
            <Avatar name={s.name} color={s.category_color} size={32} />
            <div className="min-w-0 flex-1"><p className="text-sm font-medium truncate">{s.name}</p><p className="text-xs text-muted">{FREQ_LABEL[s.frequency]}{s.price_change && s.price_change > 0 ? <span className="text-neg"> · price up {money(s.price_change)}</span> : null}</p></div>
            <span className="num text-sm font-medium">{money(-s.amount)}</span>
          </li>
        ))}
      </ul>
      <Link to="/recurring" className="mt-4 inline-flex items-center gap-1 text-[13px] text-brand font-medium">Manage <ArrowRight size={14} /></Link>
    </div>
  );
}

/* ---------------- Recent transactions ---------------- */
export function TxRow({ t, onClick }: { t: Tx; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cx('flex items-center gap-3 py-2.5', onClick && 'cursor-pointer')}>
      <Avatar name={t.merchant} color={t.category_color} size={36} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">{t.merchant}{t.pending ? <span className="text-xs text-subtle font-normal"> · pending</span> : null}</p>
        <p className="text-xs text-muted truncate">{fmtDate(t.date)} · {t.category_name || 'Uncategorized'}</p>
      </div>
      <span className={cx('num text-sm font-medium', t.kind === 'transfer' ? 'text-muted' : t.amount > 0 && 'text-pos')}>{money(t.amount, { sign: true })}</span>
    </div>
  );
}
export function RecentTransactionsWidget({ config }: WidgetProps) {
  const showIncome = useShowIncome();
  const { data } = useApi<TxList>('/transactions', { limit: config.limit || 8, no_income: showIncome ? '' : '1' });
  if (!data) return <Loading h="h-64" />;
  if (!data.items.length) return <EmptyState icon={<Icon name="arrow-left-right" />} title="No transactions yet" />;
  return (
    <div>
      <div className="divide-y divide-line -my-1">{data.items.map((t) => <TxRow key={t.id} t={t} />)}</div>
      <Link to="/transactions" className="mt-3 inline-flex items-center gap-1 text-[13px] text-brand font-medium">All transactions <ArrowRight size={14} /></Link>
    </div>
  );
}

/* ---------------- Accounts ---------------- */
const TYPE_GROUPS: [string, string[]][] = [['Cash', ['checking', 'savings', 'cash']], ['Credit', ['credit']], ['Investments', ['investment', 'crypto', 'property']], ['Loans & other', ['loan', 'other']]];
export function AccountsWidget(_: WidgetProps) {
  const { data } = useAccounts();
  if (!data) return <Loading h="h-56" />;
  const accts = data.accounts.filter((a) => !a.is_hidden);
  if (!accts.length) return <EmptyState icon={<Icon name="landmark" />} title="No accounts yet" action={<Link to="/accounts" className="text-brand text-sm font-medium">Add one</Link>} />;
  return (
    <div className="space-y-4">
      {TYPE_GROUPS.map(([label, types]) => {
        const list = accts.filter((a) => types.includes(a.type));
        if (!list.length) return null;
        return (
          <div key={label}>
            <div className="flex justify-between text-[11.5px] uppercase tracking-wide font-semibold text-subtle mb-1.5"><span>{label}</span><span className="num">{money(list.reduce((s, a) => s + a.balance, 0), { whole: true })}</span></div>
            <ul>{list.map((a) => (
              <li key={a.id} className="flex items-center justify-between py-1.5 text-sm gap-3"><span className="truncate">{a.name}{a.mask && <span className="text-subtle"> ··{a.mask}</span>}</span><span className={cx('num font-medium', a.balance < 0 && 'text-ink')}>{money(a.balance)}</span></li>
            ))}</ul>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- Money flow (Sankey) ---------------- */
function SankeyNode({ x, y, width, height, payload }: any) {
  const left = payload.side === 'in';
  const showLabel = height > 10;
  return (
    <Layer>
      <rect x={x} y={y} width={width} height={Math.max(height, 1)} rx={3} fill={payload.color} stroke="var(--surface-ring)" strokeWidth={1.5} />
      {showLabel && (
        <text x={left ? x - 8 : x + width + 8} y={y + height / 2} textAnchor={left ? 'end' : 'start'} dominantBaseline="middle" fill="var(--ink)" fontSize={12.5} fontWeight={500}>
          {payload.name.length > 20 ? payload.name.slice(0, 19) + '…' : payload.name}<tspan fill="var(--muted)" fontWeight={400}> {moneyWhole(Math.round(payload.value * 100))}</tspan>
        </text>
      )}
    </Layer>
  );
}
function SankeyLink({ sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, payload }: any) {
  // Income side takes the source's color; spending side takes the destination's.
  const color = (payload.target?.side === 'mid' ? payload.source?.color : payload.target?.color) ?? 'var(--s1)';
  return <path d={`M${sourceX},${sourceY + linkWidth / 2} C${sourceControlX},${sourceY + linkWidth / 2} ${targetControlX},${targetY + linkWidth / 2} ${targetX},${targetY + linkWidth / 2}`} fill="none" stroke={color} strokeOpacity={0.28} strokeWidth={Math.max(linkWidth, 1)} />;
}
export function MoneyFlowWidget({ config }: WidgetProps) {
  const { data } = useApi<{ totalIn: number; totalOut: number; saved: number; nodes: any[]; links: any[] }>('/analytics/flow', { range: config.range || 'last_90' });
  if (!data) return <Loading h="h-80" />;
  if (data.links.length < 2) return <EmptyState icon={<Icon name="route" />} title="Not enough data yet" body="Once you have income and spending in this period, the flow map appears here." />;
  return (
    <div>
      <div className="flex flex-wrap gap-x-8 gap-y-1 mb-2 text-[13px] text-muted">
        <span>In <b className="num text-ink font-semibold">{money(data.totalIn, { whole: true })}</b></span>
        <span>Out <b className="num text-ink font-semibold">{money(data.totalOut, { whole: true })}</b></span>
        <span>{data.saved >= 0 ? 'Saved' : 'Shortfall'} <b className={cx('num font-semibold', data.saved >= 0 ? 'text-pos' : 'text-neg')}>{money(Math.abs(data.saved), { whole: true })}</b></span>
      </div>
      <div style={{ height: 380 }}>
        <ResponsiveContainer>
          <Sankey data={{ nodes: data.nodes, links: data.links }} node={<SankeyNode />} link={<SankeyLink />} nodePadding={18} nodeWidth={10} margin={{ top: 8, right: 175, bottom: 8, left: 185 }} />
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------- Lists ---------------- */
export function TopMerchantsWidget({ config }: WidgetProps) {
  const { data } = useApi<{ items: { merchant: string; amount: number; count: number; color: string | null }[] }>('/analytics/merchants', { range: config.range || 'last_90', limit: config.limit || 8 });
  if (!data) return <Loading h="h-64" />;
  return <BarList items={data.items.map((m) => ({ label: m.merchant, value: m.amount, sub: `${m.count}×`, color: 'var(--s1)' }))} />;
}
export function IncomeSourcesWidget({ config }: WidgetProps) {
  const { data } = useApi<{ total: number; items: { merchant: string; amount: number; count: number }[] }>('/analytics/income', { range: config.range || 'last_90' });
  if (!data) return <Loading h="h-64" />;
  return (
    <div>
      <p className="text-[13px] text-muted mb-4"><span className="num font-semibold text-ink text-lg">{money(data.total, { whole: true })}</span> earned in {rangeLabel(config.range || 'last_90').toLowerCase()}</p>
      <BarList items={data.items.slice(0, 8).map((m) => ({ label: m.merchant, value: m.amount, sub: `${m.count}×` }))} color="var(--s3)" empty="No income in this period." />
    </div>
  );
}

export function CategoryTrendWidget({ config }: WidgetProps) {
  const cid = config.category_id;
  const { data } = useApi<{ category: { name: string; color: string }; months: { month: string; value: number }[]; average: number }>('/analytics/category-trend', { category_id: cid, range: config.range || 'last_12m' }, Boolean(cid));
  if (!cid) return <EmptyState icon={<Icon name="trending-up" />} title="Pick a category" body="Open this widget's settings and choose a category to track." />;
  if (!data) return <Loading h="h-64" />;
  return (
    <div>
      <div className="flex items-end justify-between mb-3 gap-3">
        <div className="flex items-center gap-2"><i className="size-3 rounded-[4px]" style={{ background: data.category.color }} /><span className="font-medium">{data.category.name}</span></div>
        <p className="text-[13px] text-muted">Average <span className="num font-semibold text-ink">{money(data.average, { whole: true })}</span>/mo</p>
      </div>
      <div style={{ height: 200 }}>
        <ResponsiveContainer>
          <BarChart data={data.months} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="24%">
            <CartesianGrid {...GRID} />
            <XAxis dataKey="month" {...AXIS} tickFormatter={(m: string) => fmtMonth(m)} />
            <YAxis {...AXIS} width={52} tickFormatter={compactTick} />
            <Tooltip cursor={{ fill: 'var(--surface-2)', opacity: 0.6 }} content={({ active, payload }) => active && payload?.length ? <TipBox title={fmtMonth(payload[0].payload.month, true)} rows={[{ label: data.category.name, value: money(payload[0].payload.value, { whole: true }), color: data.category.color }]} /> : null} />
            <Bar dataKey="value" fill={data.category.color} radius={[4, 4, 0, 0]} maxBarSize={30} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function GoalsWidget(_: WidgetProps) {
  const { data } = useGoals();
  if (!data) return <Loading h="h-56" />;
  const goals = data.filter((g) => !g.archived);
  if (!goals.length) return <EmptyState icon={<Icon name="target" />} title="No goals yet" body="Saving for something? Track it here." action={<Link to="/goals?new=1" className="text-brand text-sm font-medium">Create a goal</Link>} />;
  return (
    <ul className="space-y-4">
      {goals.slice(0, 5).map((g) => (
        <li key={g.id}>
          <div className="flex items-center justify-between text-sm mb-1.5 gap-3"><span className="flex items-center gap-2 font-medium truncate"><span className="size-6 rounded-lg grid place-items-center text-white" style={{ background: g.color }}><Icon name={g.icon} size={13} /></span>{g.name}</span><span className="num text-[13px] text-muted shrink-0">{money(g.saved, { whole: true })} / {money(g.target, { whole: true })}</span></div>
          <Progress value={g.progress} color={g.color} />
        </li>
      ))}
    </ul>
  );
}

export function NoteWidget({ config }: WidgetProps) {
  return config.text ? <p className="text-sm whitespace-pre-wrap leading-relaxed">{config.text}</p> : <p className="text-sm text-muted">Empty note. Open settings to write something.</p>;
}


/* ---------------- Plan, safe to spend, insights, forecast, debt ---------------- */
export function PlanTodayWidget(_: WidgetProps) {
  const { data } = usePlan();
  if (!data) return <Loading h="h-40" />;
  const rows = data.groups.flatMap((g) => g.items);
  if (!rows.length) return <EmptyState icon={<Icon name="check" />} title="Nothing planned today" body="Add checks and bills to your plan." action={<Link to="/" className="text-brand text-sm font-medium">Open plan</Link>} />;
  return (
    <div>
      <div className="flex items-center gap-3 mb-3"><span className="text-sm font-semibold num">{data.stats.done} of {data.stats.total}</span><Progress value={data.stats.total ? data.stats.done / data.stats.total : 0} className="flex-1" height={6} /></div>
      <ul className="space-y-2">
        {rows.slice(0, 6).map((r) => (
          <li key={r.key} className="flex items-center gap-2.5 text-sm"><span className={cx('size-5 rounded-full border-2 grid place-items-center shrink-0', r.done ? 'bg-brand border-brand' : 'border-line')}>{r.done && <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 3" fill="none" stroke="var(--on-brand)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span><span className={cx('truncate', r.done && 'text-subtle line-through')}>{r.title}</span></li>
        ))}
      </ul>
      <Link to="/" className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-brand">Open plan <ArrowRight size={14} /></Link>
    </div>
  );
}

export function SafeToSpendWidget(_: WidgetProps) {
  const { data } = usePlan();
  if (!data) return <Loading h="h-28" />;
  const s = data.safe;
  if (s.mode === 'none') return <p className="text-sm text-muted">Set a budget or log a few weeks of spending and this fills in.</p>;
  return (
    <div>
      <p className="text-[13px] font-medium text-muted">Safe to spend today</p>
      <p className="text-[30px] leading-9 font-semibold tracking-tight num mt-1.5">{money(Math.max(0, s.per_day), { whole: true })}</p>
      <p className="text-xs text-subtle mt-1 num">{s.left >= 0 ? `${money(s.left, { whole: true })} left for ${s.days_left} more days` : `${money(-s.left, { whole: true })} over for the month`}</p>
    </div>
  );
}

export function InsightsWidget({ config }: WidgetProps) {
  const { data } = useInsights();
  if (!data) return <Loading h="h-40" />;
  if (!data.length) return <p className="text-sm text-muted">Nothing unusual. Quiet is good.</p>;
  const dot = { good: 'bg-pos', warn: 'bg-warn', bad: 'bg-neg', info: 'bg-brand' };
  return (
    <ul className="space-y-3.5">
      {data.slice(0, Number(config.limit) || 4).map((i) => (
        <li key={i.id} className="flex gap-3"><span className={cx('size-2 rounded-full mt-1.5 shrink-0', dot[i.tone])} />
          <div className="min-w-0"><p className="text-sm font-medium leading-snug">{i.to ? <Link to={i.to} className="hover:text-brand">{i.title}</Link> : i.title}</p><p className="text-[13px] text-muted mt-0.5">{i.body}</p></div></li>
      ))}
    </ul>
  );
}

export function ForecastWidget({ config }: WidgetProps) {
  const { data } = useForecast(Number(config.days) || 60);
  if (!data) return <Loading h="h-56" />;
  if (!data.has_cash) return <p className="text-sm text-muted">Add a checking or cash account to see a forecast.</p>;
  const neg = data.low && data.low.balance < 0;
  return (
    <div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 mb-3 text-[13px] text-muted"><span>Lowest <b className={cx('num font-semibold', neg ? 'text-neg' : 'text-ink')}>{data.low ? money(data.low.balance, { whole: true }) : '—'}</b></span><span>In {Number(config.days) || 60} days <b className="num font-semibold text-ink">{money(data.end, { whole: true })}</b></span></div>
      <div style={{ height: CHART_H - 40 }}>
        <ResponsiveContainer>
          <AreaChart data={data.points} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <defs><linearGradient id="wfc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--s1)" stopOpacity={0.28} /><stop offset="100%" stopColor="var(--s1)" stopOpacity={0.02} /></linearGradient></defs>
            <CartesianGrid {...GRID} /><XAxis dataKey="date" {...AXIS} tickFormatter={(d: string) => fmtDate(d)} minTickGap={40} /><YAxis {...AXIS} width={48} tickFormatter={compactTick} />
            <Tooltip content={({ active, payload }) => active && payload?.length ? <TipBox title={fmtDate(payload[0].payload.date)} rows={[{ label: 'Balance', value: money(payload[0].payload.balance, { whole: true }), color: 'var(--s1)' }]} /> : null} />
            <Area dataKey="balance" type="monotone" stroke="var(--s1)" strokeWidth={2} fill="url(#wfc)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function DebtPayoffWidget(_: WidgetProps) {
  const { data } = useApi<{ total: number; minimums: number; debts: unknown[]; plan: { payoff_date: string | null; capped: boolean } }>('/debts', { extra: 0 });
  if (!data) return <Loading h="h-28" />;
  if (!data.debts.length) return <p className="text-sm text-muted">No debts. Enjoy that.</p>;
  return (
    <div>
      <p className="text-[13px] font-medium text-muted">Total owed</p>
      <p className="text-[28px] leading-9 font-semibold tracking-tight num mt-1.5">{money(data.total, { whole: true })}</p>
      <p className="text-xs text-subtle mt-1">{data.plan.capped ? 'Set APR and minimums to see a date' : data.plan.payoff_date ? `Debt free ${fmtDate(data.plan.payoff_date, { year: true })} at minimums` : ''}</p>
      <Link to="/debts" className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-brand">Payoff planner <ArrowRight size={14} /></Link>
    </div>
  );
}
