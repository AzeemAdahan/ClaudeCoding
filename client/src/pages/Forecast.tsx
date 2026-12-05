import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingUp } from 'lucide-react';
import { useForecast } from '../lib/hooks';
import { fmtDate, money } from '../lib/format';
import { AXIS, GRID, TipBox, compactTick } from '../components/charts';
import { Callout, Card, EmptyState, PageHeader, SectionTitle, Segmented, Skeleton } from '../components/ui';

export function Forecast() {
  const [days, setDays] = useState('60');
  const [all, setAll] = useState(false);
  const { data, isLoading } = useForecast(Number(days));
  if (isLoading || !data) return <div className="space-y-4"><Skeleton className="h-10 w-56" /><Skeleton className="h-72" /></div>;
  if (!data.has_cash) return <div><PageHeader title="Cash forecast" sub="Where your checking balance is heading." /><EmptyState icon={<TrendingUp />} title="Add a checking or cash account" body="The forecast starts from your cash balance, then adds paychecks and subtracts bills and your usual spending." /></div>;

  const events = data.points.flatMap((p) => p.events.map((e) => ({ date: p.date, ...e })));
  const negative = data.low && data.low.balance < 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Cash forecast" sub="Your cash balance if the next weeks look like your recent ones." actions={<Segmented value={days} onChange={setDays} options={[{ value: '30', label: '30 days' }, { value: '60', label: '60' }, { value: '90', label: '90' }]} />} />
      {negative && <Callout tone="neg">You could dip below zero around {fmtDate(data.low!.date)}. That is a good week to move money in or hold off on spending.</Callout>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <Card className="col-span-2 sm:col-span-1"><p className="text-[13px] text-muted font-medium">Today</p><p className="text-[26px] font-semibold tracking-tight num mt-1">{money(data.start, { whole: true })}</p></Card>
        <Card><p className="text-[13px] text-muted font-medium">Lowest point</p><p className={`text-[22px] sm:text-[26px] font-semibold tracking-tight num mt-1 ${negative ? 'text-neg' : ''}`}>{data.low ? money(data.low.balance, { whole: true }) : '—'}</p><p className="text-xs text-subtle mt-1">{data.low ? fmtDate(data.low.date) : ''}</p></Card>
        <Card><p className="text-[13px] text-muted font-medium">In {days} days</p><p className="text-[22px] sm:text-[26px] font-semibold tracking-tight num mt-1">{money(data.end, { whole: true })}</p><p className="text-xs text-subtle mt-1 num">About {money(data.per_day, { whole: true })} a day on everyday spending</p></Card>
      </div>
      <Card>
        <SectionTitle title="Projected balance" />
        <div className="h-72 -ml-2">
          <ResponsiveContainer>
            <AreaChart data={data.points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs><linearGradient id="fc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} /><stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} /></linearGradient></defs>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="date" {...AXIS} tickFormatter={(d: string) => fmtDate(d)} minTickGap={40} />
              <YAxis {...AXIS} width={52} tickFormatter={compactTick} />
              <ReferenceLine y={0} stroke="var(--neg)" strokeDasharray="4 4" />
              <Tooltip content={({ active, payload }) => active && payload?.length ? <TipBox title={fmtDate(payload[0].payload.date, { weekday: true })} rows={[{ label: 'Balance', value: money(payload[0].payload.balance, { whole: true }), color: 'var(--brand)' }, ...payload[0].payload.events.map((e: { name: string; amount: number }) => ({ label: e.name, value: money(e.amount, { sign: true }) }))]} /> : null} />
              <Area dataKey="balance" type="monotone" stroke="var(--brand)" strokeWidth={2} fill="url(#fc)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card pad={false}>
        <div className="p-5 pb-2"><SectionTitle title="What is coming" sub="Bills and paychecks in this window" /></div>
        <div className="divide-y divide-line">
          {events.length === 0 && <p className="p-5 text-sm text-muted">No bills or paychecks scheduled.</p>}
          {(all ? events : events.slice(0, 8)).map((e, i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="font-medium truncate">{e.name}</p><p className="text-[13px] text-muted">{fmtDate(e.date, { weekday: true })}</p></div><p className={`font-semibold num shrink-0 ${e.amount > 0 ? 'text-pos' : ''}`}>{money(e.amount, { sign: true })}</p></div>
          ))}
          {events.length > 8 && <button onClick={() => setAll(!all)} className="press w-full py-3.5 text-[14px] font-semibold text-brand">{all ? 'Show less' : `Show all ${events.length}`}</button>}
        </div>
      </Card>
    </div>
  );
}
