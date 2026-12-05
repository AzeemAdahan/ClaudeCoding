import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CreditCard, Landmark, PartyPopper } from 'lucide-react';
import { useApi, useAction } from '../lib/hooks';
import { api } from '../lib/api';
import { fmtDate, money, toCents } from '../lib/format';
import { AXIS, GRID, TipBox, compactTick } from '../components/charts';
import { Button, Callout, Card, EmptyState, Field, Input, Modal, MoneyInput, PageHeader, SectionTitle, Segmented, Skeleton } from '../components/ui';

interface DebtsData {
  debts: { id: number; name: string; type: string; balance: number; apr: number; min_payment: number }[]; total: number; minimums: number; strategy: 'avalanche' | 'snowball'; extra: number;
  plan: { months: number; total_interest: number; total_paid: number; capped: boolean; payoff_date: string | null; order: { id: number; name: string; month: number | null; date: string | null; interest: number }[]; series: { month: number; balance: number }[] };
  baseline: { months: number; total_interest: number; capped: boolean };
  other: { strategy: string; months: number; total_interest: number; capped: boolean };
}

const span = (m: number) => { const y = Math.floor(m / 12), r = m % 12; return [y ? `${y} yr` : '', r ? `${r} mo` : ''].filter(Boolean).join(' ') || '0 mo'; };

export function Debts() {
  const [strategy, setStrategy] = useState<'avalanche' | 'snowball'>('avalanche');
  const [extra, setExtra] = useState('100');
  const cents = Math.max(0, toCents(extra || '0'));
  const { data, isLoading } = useApi<DebtsData>('/debts', { strategy, extra: cents });
  const [edit, setEdit] = useState<DebtsData['debts'][number] | null>(null);

  if (isLoading || !data) return <div className="space-y-4"><Skeleton className="h-10 w-56" /><Skeleton className="h-40" /><Skeleton className="h-72" /></div>;
  if (data.debts.length === 0) return (
    <div><PageHeader title="Debt payoff" sub="See how fast you can be debt free." />
      <EmptyState icon={<PartyPopper />} title="No debts to pay off" body="Credit cards and loans with a balance you owe show up here. Add one under Accounts and enter its APR." action={<Link to="/accounts"><Button variant="primary">Go to accounts</Button></Link>} /></div>
  );

  const saved = data.baseline.capped ? null : data.baseline.total_interest - data.plan.total_interest;
  const faster = data.baseline.months - data.plan.months;
  const alt = data.other;
  const altBetter = !alt.capped && !data.plan.capped && alt.total_interest < data.plan.total_interest - 100;

  return (
    <div className="space-y-5">
      <PageHeader title="Debt payoff" sub="Pick a method, add an extra payment, and watch the date move." />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <Card className="col-span-2 sm:col-span-1"><p className="text-[13px] text-muted font-medium">Total owed</p><p className="text-[26px] font-semibold tracking-tight num mt-1">{money(data.total, { whole: true })}</p><p className="text-xs text-subtle mt-1 num">Minimums {money(data.minimums, { whole: true })} a month</p></Card>
        <Card><p className="text-[13px] text-muted font-medium">Debt free</p><p className="text-[21px] sm:text-[26px] font-semibold tracking-tight mt-1">{data.plan.capped ? 'Not on this plan' : data.plan.payoff_date ? fmtDate(data.plan.payoff_date, { year: true }) : '—'}</p><p className="text-xs text-subtle mt-1">{data.plan.capped ? 'Payments do not cover interest. Add APR and minimums, or pay more.' : span(data.plan.months)}</p></Card>
        <Card><p className="text-[13px] text-muted font-medium">Interest you will pay</p><p className="text-[21px] sm:text-[26px] font-semibold tracking-tight num mt-1">{money(data.plan.total_interest, { whole: true })}</p>
          <p className="text-xs text-pos mt-1 num">{saved != null && saved > 100 ? `${money(saved, { whole: true })} less than minimums only` : 'Same as minimums only'}</p></Card>
      </div>

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Method" hint={strategy === 'avalanche' ? 'Highest APR first. Pays the least interest.' : 'Smallest balance first. Quick wins keep you going.'}>
            <Segmented value={strategy} onChange={setStrategy} options={[{ value: 'avalanche', label: 'Avalanche' }, { value: 'snowball', label: 'Snowball' }]} />
          </Field>
          <Field label="Extra each month" hint={faster > 0 ? `${span(faster)} sooner than minimums alone` : undefined}><MoneyInput value={extra} onChange={setExtra} placeholder="0" /></Field>
        </div>
        {altBetter && <Callout tone="info" className="mt-4">{alt.strategy === 'avalanche' ? 'Avalanche' : 'Snowball'} would save about {money(data.plan.total_interest - alt.total_interest, { whole: true })} more in interest.</Callout>}
      </Card>

      <Card>
        <SectionTitle title="Balance over time" sub="Total debt remaining each month" />
        <div className="h-60 -ml-2">
          <ResponsiveContainer>
            <AreaChart data={data.plan.series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs><linearGradient id="debtfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} /><stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} /></linearGradient></defs>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="month" {...AXIS} tickFormatter={(m) => (m === 0 ? 'Now' : `${m}m`)} minTickGap={32} />
              <YAxis {...AXIS} width={52} tickFormatter={compactTick} />
              <Tooltip content={({ active, payload }) => active && payload?.length ? <TipBox title={payload[0].payload.month === 0 ? 'Today' : `In ${span(payload[0].payload.month)}`} rows={[{ label: 'Owed', value: money(payload[0].payload.balance, { whole: true }), color: 'var(--brand)' }]} /> : null} />
              <Area dataKey="balance" type="monotone" stroke="var(--brand)" strokeWidth={2} fill="url(#debtfill)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card pad={false}>
        <div className="p-5 pb-2"><SectionTitle title="Your debts" sub="Tap one to set its APR and minimum payment" /></div>
        <div className="divide-y divide-line">
          {data.debts.map((d) => {
            const o = data.plan.order.find((x) => x.id === d.id);
            const idx = data.plan.order.findIndex((x) => x.id === d.id);
            return (
              <button key={d.id} onClick={() => setEdit(d)} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-surface-2/60">
                <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0">{d.type === 'loan' ? <Landmark size={18} /> : <CreditCard size={18} />}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate">{d.name}{idx === 0 && !data.plan.capped && <span className="ml-2 text-[11px] font-semibold text-brand uppercase tracking-wide">Target</span>}</span>
                  <span className="block text-[13px] text-muted num">{d.apr ? `${d.apr}% APR` : 'No APR set'} · min {money(d.min_payment, { whole: true })}{o?.date ? ` · paid off ${fmtDate(o.date, { year: true })}` : ''}</span>
                </span>
                <span className="font-semibold num">{money(d.balance, { whole: true })}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {edit && <DebtEdit debt={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function DebtEdit({ debt, onClose }: { debt: DebtsData['debts'][number]; onClose: () => void }) {
  const [apr, setApr] = useState(String(debt.apr || ''));
  const [min, setMin] = useState(debt.min_payment ? (debt.min_payment / 100).toFixed(2) : '');
  const save = useAction(() => api.patch(`/accounts/${debt.id}`, { apr: Number(apr) || 0, min_payment: Math.abs(toCents(min || '0')) }), { success: 'Saved', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={debt.name} size="sm" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="APR (%)" hint="Your card or loan statement shows this."><Input inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="22.9" autoFocus /></Field>
        <Field label="Minimum payment per month"><MoneyInput value={min} onChange={setMin} placeholder="35.00" /></Field>
      </div>
    </Modal>
  );
}
