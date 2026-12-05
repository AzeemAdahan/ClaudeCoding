import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, CreditCard, Eye, EyeOff, Gift, Pencil, Percent, Receipt, Repeat, Sparkles, Trash2, TrendingDown } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../lib/api';
import { useAccounts, useAction, useApi } from '../lib/hooks';
import { dueIn, fmtDate, fmtMonth, FREQ_LABEL, money, pct } from '../lib/format';
import type { AccountDetail as Detail } from '../lib/types';
import { AXIS, BarList, compactTick, GRID, TipBox } from '../components/charts';
import { Badge, Button, Card, Progress, SectionTitle, Segmented, Skeleton, cx } from '../components/ui';
import type { Account } from '../lib/types';
import { AccountModal, DeleteAccountModal } from './Accounts';
import { issuerFor } from '../lib/cards';

const PERIODS = [{ value: 'cycle', label: 'Statement' }, { value: 'month', label: 'Month' }, { value: '90d', label: '90 days' }, { value: '12m', label: 'Year' }];
const utilTone = (u: number) => (u >= 0.5 ? 'neg' : u >= 0.3 ? 'warn' : 'pos') as 'neg' | 'warn' | 'pos';

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'neg' | 'pos' }) {
  return (
    <Card className="!p-4">
      <p className="text-[12px] text-muted font-medium">{label}</p>
      <p className={cx('text-lg font-semibold num mt-1', tone === 'neg' && 'text-neg', tone === 'pos' && 'text-pos')}>{value}</p>
      {sub && <p className="text-[11.5px] text-subtle mt-0.5">{sub}</p>}
    </Card>
  );
}

export function AccountDetail() {
  const { id } = useParams();
  const [period, setPeriod] = useState('cycle');
  const { data: d, isLoading } = useApi<Detail>(`/accounts/${id}/detail`, { period });
  const { data: all } = useAccounts();
  const nav = useNavigate();
  const [editing, setEditing] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const toggleHide = useAction((a: Account) => api.patch(`/accounts/${a.id}`, { is_hidden: !a.is_hidden }), { success: 'Updated' });
  const acct = all?.accounts.find((x) => x.id === Number(id));
  if (isLoading || !d) return <div className="space-y-4 max-w-3xl mx-auto"><Skeleton className="h-10 w-48" /><Skeleton className="h-44" /><Skeleton className="h-64" /></div>;

  const { account: a, card: c, summary: s } = d;
  const issuer = a.type === 'credit' ? issuerFor(a) : undefined;
  const bg = issuer?.color ?? '#475569';
  const months = d.months.map((m) => ({ ...m, label: fmtMonth(m.month) }));

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <Link to="/accounts" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft size={15} />Cards and accounts</Link>

      <div className="rounded-[28px] text-white p-6 shadow-card" style={{ background: `linear-gradient(135deg, ${bg}, color-mix(in srgb, ${bg} 55%, #000))` }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.12em] opacity-80">{a.type === 'credit' ? 'CREDIT CARD' : a.type.toUpperCase()}{a.mask ? ` ··${a.mask}` : ''}</p>
            <h1 className="text-[28px] leading-tight font-semibold tracking-tight mt-1 truncate">{a.name}</h1>
            <p className="text-sm opacity-90">{a.institution || 'Manual account'}</p>
          </div>
          <CreditCard size={26} className="opacity-80 shrink-0" />
        </div>
        <div className="mt-6">
          <p className="text-[11px] font-semibold tracking-[0.12em] opacity-80">{c ? 'YOU OWE' : 'BALANCE'}</p>
          <p className="text-[40px] leading-none font-semibold tracking-tight num mt-1.5">{money(c ? c.owed : a.balance, { whole: true })}</p>
          {c && c.limit > 0 && (
            <>
              <div className="mt-4 h-2.5 rounded-full bg-white/25 overflow-hidden"><div className="h-full rounded-full bg-white" style={{ width: `${Math.min(1, c.owed / c.limit) * 100}%` }} /></div>
              <p className="text-sm opacity-90 mt-2 num">{pct(c.owed / c.limit)} of {money(c.limit, { whole: true })} limit used · {money(Math.max(0, c.limit - c.owed), { whole: true })} available</p>
            </>
          )}
        </div>
      </div>

      {acct && (
        <div className="flex flex-wrap gap-2">
          <Button icon={<Pencil size={15} />} onClick={() => setEditing(acct)}>Edit</Button>
          <Button icon={acct.is_hidden ? <Eye size={15} /> : <EyeOff size={15} />} loading={toggleHide.isPending} onClick={() => toggleHide.mutate(acct)}>{acct.is_hidden ? 'Show' : 'Hide'}</Button>
          {!acct.item_id && <Button className="text-neg" icon={<Trash2 size={15} />} onClick={() => setDeleting(acct)}>Delete</Button>}
          {acct.is_hidden && <span className="self-center text-xs text-muted">Hidden from lists and net worth</span>}
        </div>
      )}

      {c && (
        <>
          {(c.limit === 0 || c.statement_day == null || c.due_day == null) && (
            <Card className="!p-4 flex items-start gap-3"><Sparkles size={18} className="text-brand mt-0.5 shrink-0" /><p className="text-sm text-muted">Add your credit limit, statement closing day and payment due day (Edit on the Accounts page) to unlock utilization, due date countdown and statement estimates.</p></Card>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Stat label="Next payment due" value={c.next_due ? fmtDate(c.next_due) : 'Not set'} sub={c.next_due ? dueIn(c.next_due) : 'Add a due day'} tone={c.days_to_due != null && c.days_to_due <= 3 ? 'neg' : undefined} />
            <Stat label="Statement balance" value={c.statement_balance != null ? money(c.statement_balance, { whole: true }) : 'Not set'} sub={c.statement_day ? `closes day ${c.statement_day} (estimate)` : 'Add a closing day'} />
            <Stat label="This statement" value={money(c.cycle.spent, { whole: true })} sub={`${c.cycle.count} purchases · ${c.cycle.days_left} days left`} />
            <Stat label="Projected" value={c.cycle.projected != null ? money(c.cycle.projected, { whole: true }) : '—'} sub={c.cycle.prev_spent != null ? `last statement ${money(c.cycle.prev_spent, { whole: true })}` : 'at your current pace'} />
          </div>

          {c.utilization != null && (
            <Card>
              <SectionTitle title="Utilization" sub="Under 30% is easiest on your credit score." />
              <div className="flex items-baseline justify-between mb-2"><span className="text-2xl font-semibold num">{pct(c.utilization)}</span><Badge tone={utilTone(c.utilization)}>{c.utilization < 0.3 ? 'Healthy' : c.utilization < 0.5 ? 'Getting high' : 'High'}</Badge></div>
              <Progress value={c.utilization} tone={utilTone(c.utilization)} height={8} />
              {(c.pay_to_30 != null || c.pay_to_10 != null) && (
                <div className="grid grid-cols-2 gap-3 mt-4">
                  {c.pay_to_30 != null && <div className="rounded-2xl bg-surface-2 px-3.5 py-3"><p className="text-[12px] text-muted">Pay to reach 30%</p><p className="font-semibold num">{c.pay_to_30 > 0 ? money(c.pay_to_30, { whole: true }) : 'Already there'}</p></div>}
                  {c.pay_to_10 != null && <div className="rounded-2xl bg-surface-2 px-3.5 py-3"><p className="text-[12px] text-muted">Pay to reach 10%</p><p className="font-semibold num">{c.pay_to_10 > 0 ? money(c.pay_to_10, { whole: true }) : 'Already there'}</p></div>}
                </div>
              )}
            </Card>
          )}

          {c.apr > 0 && (
            <Card>
              <SectionTitle title="Interest" sub={`${c.apr}% APR`} action={<Percent size={16} className="text-muted" />} />
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-surface-2 px-3.5 py-3"><p className="text-[12px] text-muted">If you carry it a month</p><p className="font-semibold num">{money(c.interest_per_month)}</p></div>
                <div className="rounded-2xl bg-surface-2 px-3.5 py-3"><p className="text-[12px] text-muted">Minimum payment</p><p className="font-semibold num">{c.min_payment ? money(c.min_payment) : 'Not set'}</p></div>
              </div>
              {c.payoff_minimum && c.payoff_minimum.months != null && (
                <p className="text-sm text-muted mt-3 flex items-start gap-2"><TrendingDown size={16} className="mt-0.5 shrink-0" />Paying only the minimum clears it in about <b className="text-ink">{c.payoff_minimum.months} months</b> and costs <b className="text-ink">{money(c.payoff_minimum.interest ?? 0, { whole: true })}</b> in interest.</p>
              )}
              <p className="text-xs text-subtle mt-2">Estimates from your balance and APR. Your statement is the source of truth.</p>
            </Card>
          )}

          {c.rewards_rate > 0 && (
            <Card className="flex items-center gap-4">
              <span className="size-11 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><Gift size={20} /></span>
              <div className="flex-1 min-w-0"><p className="font-semibold">Rewards at {c.rewards_rate}%</p><p className="text-[13px] text-muted">About {money(c.rewards_cycle ?? 0)} this statement · {money(c.rewards_year ?? 0, { whole: true })} this year</p></div>
            </Card>
          )}
        </>
      )}

      {!c && (
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Spent this month" value={money(s.month_spent, { whole: true })} sub={`${s.month_count} purchases`} />
          <Stat label="Monthly average" value={money(s.avg_month, { whole: true })} sub="over the months you have data" />
        </div>
      )}

      <div className="space-y-2.5">
        <h2 className="text-[15px] font-semibold px-1">Where it went</h2>
        <Segmented value={period} onChange={setPeriod} options={PERIODS} />
      </div>
      <Card>
        <p className="text-sm text-muted mb-4">{d.window.label} · <span className="num font-medium text-ink">{money(s.window_spent, { whole: true })}</span> across {s.window_count} {s.window_count === 1 ? 'purchase' : 'purchases'}</p>
        <BarList items={d.categories.slice(0, 8).map((x) => ({ label: x.name, value: x.amount, sub: pct(x.pct), color: x.color }))} />
      </Card>

      <Card>
        <SectionTitle title="Top merchants" sub={d.window.label} />
        <BarList items={d.merchants.map((m) => ({ label: m.merchant, value: m.amount, sub: `${m.count}×` }))} />
      </Card>

      {months.length > 0 && (
        <Card>
          <SectionTitle title="Last 12 months" sub="Spending on this account" />
          <div className="h-52 -ml-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months} barCategoryGap="22%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="label" {...AXIS} interval="preserveStartEnd" />
                <YAxis {...AXIS} width={48} tickFormatter={compactTick} />
                <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={({ active, payload }) => active && payload?.length ? <TipBox title={payload[0].payload.label} rows={[{ label: 'Spent', value: money(payload[0].payload.spent), color: 'var(--s1)' }, { label: 'Paid off', value: money(payload[0].payload.payments) }]} /> : null} />
                <Bar dataKey="spent" fill="var(--s1)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {d.cycles.length > 0 && (
        <Card pad={false}>
          <div className="p-5 pb-2"><SectionTitle title="Statements" sub="Recent cycles, newest first" /></div>
          <div className="divide-y divide-line">
            {d.cycles.map((x) => (
              <div key={x.start} className="flex items-center gap-3 px-5 py-3">
                <CalendarClock size={16} className="text-subtle shrink-0" />
                <div className="min-w-0 flex-1"><p className="text-sm font-medium">{fmtDate(x.start)} to {fmtDate(x.end)}</p><p className="text-xs text-muted">{x.count} purchases · paid {money(x.payments, { whole: true })}</p></div>
                <span className="num font-semibold">{money(x.spent, { whole: true })}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {d.subscriptions.length > 0 && (
        <Card pad={false}>
          <div className="p-5 pb-2"><SectionTitle title="Bills and subscriptions here" /></div>
          <div className="divide-y divide-line">
            {d.subscriptions.map((x) => (
              <div key={x.id} className="flex items-center gap-3 px-5 py-3"><Repeat size={15} className="text-subtle shrink-0" /><div className="flex-1 min-w-0"><p className="text-sm font-medium truncate">{x.name}</p><p className="text-xs text-muted">{FREQ_LABEL[x.frequency] ?? x.frequency} · next {fmtDate(x.next_due)}</p></div><span className="num font-semibold">{money(x.amount)}</span></div>
            ))}
          </div>
        </Card>
      )}

      {d.payments.length > 0 && (
        <Card pad={false}>
          <div className="p-5 pb-2"><SectionTitle title="Payments" /></div>
          <div className="divide-y divide-line">
            {d.payments.map((x) => <div key={x.id} className="flex items-center gap-3 px-5 py-3"><p className="flex-1 text-sm truncate">{x.merchant}<span className="text-muted"> · {fmtDate(x.date)}</span></p><span className="num font-semibold text-pos">{money(x.amount)}</span></div>)}
          </div>
        </Card>
      )}

      <Card pad={false}>
        <div className="p-5 pb-2"><SectionTitle title="Recent activity" sub={s.review > 0 ? `${s.review} to review` : undefined} action={<Link to={`/transactions?account=${a.id}`} className="text-sm text-brand font-medium">See all</Link>} /></div>
        {d.recent.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Nothing here yet.</p> : (
          <div className="divide-y divide-line">
            {d.recent.map((x) => (
              <div key={x.id} className="flex items-center gap-3 px-5 py-3">
                <span className="size-2.5 rounded-full shrink-0" style={{ background: x.category_color ?? 'var(--subtle)' }} />
                <div className="min-w-0 flex-1"><p className="text-sm font-medium truncate">{x.merchant}</p><p className="text-xs text-muted truncate">{fmtDate(x.date)} · {x.category_name ?? 'Uncategorized'}{x.needs_review ? ' · review' : ''}</p></div>
                <span className={cx('num font-semibold', x.amount > 0 && 'text-pos')}>{money(x.amount, { sign: true })}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {s.biggest && <p className="text-xs text-subtle flex items-center gap-1.5 px-1"><Receipt size={13} />Biggest purchase here: {s.biggest.merchant}, {money(s.biggest.amount, { whole: true })} on {fmtDate(s.biggest.date)}.</p>}
      <AccountModal target={editing} onClose={() => setEditing(null)} onDelete={setDeleting} />
      <DeleteAccountModal acct={deleting} onClose={() => setDeleting(null)} onDone={() => nav('/accounts', { replace: true })} />
    </div>
  );
}
