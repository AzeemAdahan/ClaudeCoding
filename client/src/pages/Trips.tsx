import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarRange, MapPin, Paperclip, Pencil, Plane, Plus, Scissors, Trash2, Unlink, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { fmtDate, fromCents, money, todayISO, toCents, addDaysISO } from '../lib/format';
import { openQuickAdd, toast } from '../lib/store';
import { Icon } from '../lib/icons';
import type { Trip, TripDetail } from '../lib/types';
import { SplitModal, SplitSection, TRIP_PARTS, type SplitTarget } from './TripSplit';
import { Badge, Button, Card, ConfirmModal, EmptyState, Field, Input, Modal, MoneyInput, PageHeader, Progress, SectionTitle, Skeleton, Textarea, cx } from '../components/ui';

const CATS = TRIP_PARTS;
const CAT_ICON: Record<string, string> = { Flights: 'plane', Lodging: 'home', Food: 'utensils', Transport: 'bus', Activities: 'camera', Shopping: 'shopping-bag', Other: 'tag' };
const COLORS = ['#c4622d', '#2a6fdb', '#2f7d4f', '#8a4bb8', '#d9a01e', '#d6547a', '#475569'];
const TRIP_ICONS = ['plane', 'palm', 'camera', 'car', 'home', 'bike', 'gem', 'heart'];

const tone = (spent: number, budget: number) => (budget > 0 && spent > budget ? 'neg' : budget > 0 && spent / budget > 0.85 ? 'warn' : 'brand') as 'neg' | 'warn' | 'brand';
const when = (t: Pick<Trip, 'start_date' | 'end_date'>) => `${fmtDate(t.start_date)} to ${fmtDate(t.end_date, { year: true })}`;

/* ---------------- List ---------------- */
export function Trips() {
  const { data, isLoading } = useApi<{ trips: Trip[] }>('/trips');
  const [sp, setSp] = useSearchParams();
  const [editing, setEditing] = useState<Trip | 'new' | null>(sp.get('new') ? 'new' : null);
  const nav = useNavigate();
  const trips = data?.trips ?? [];
  const groups: [string, Trip[]][] = [['On now', trips.filter((t) => t.status === 'active')], ['Coming up', trips.filter((t) => t.status === 'upcoming').reverse()], ['Past trips', trips.filter((t) => t.status === 'past')]];

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <PageHeader title="Trips" sub="Plan what a trip should cost, then watch it as you spend." actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>New trip</Button>} />
      {isLoading ? <Skeleton className="h-48" /> : trips.length === 0 ? (
        <EmptyState icon={<Plane />} title="No trips yet" body="Add Spain, a weekend away, anything. Set a budget by category, and every purchase on the trip counts toward it." action={<Button variant="primary" onClick={() => setEditing('new')}>Plan a trip</Button>} />
      ) : groups.map(([label, list]) => list.length > 0 && (
        <section key={label} className="space-y-2.5">
          <h2 className="text-sm font-semibold text-muted px-1">{label}</h2>
          {list.map((t) => {
            const left = t.budget - t.spent;
            return (
              <Link key={t.id} to={`/trips/${t.id}`} className="press block rounded-[24px] bg-surface border border-line shadow-card p-4">
                <div className="flex items-center gap-3">
                  <span className="size-12 rounded-full grid place-items-center text-white shrink-0" style={{ background: t.color }}><Icon name={t.icon} size={22} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[17px] leading-tight truncate">{t.name}</p>
                    <p className="text-[13px] text-muted truncate">{t.destination ? `${t.destination} · ` : ''}{when(t)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold num">{money(t.spent, { whole: true })}</p>
                    <p className="text-[12px] text-muted num">{t.budget > 0 ? `of ${money(t.budget, { whole: true })}` : 'no budget'}</p>
                  </div>
                </div>
                {t.budget > 0 && (
                  <>
                    <Progress value={t.spent / t.budget} tone={tone(t.spent, t.budget)} className="mt-3.5" height={6} />
                    <p className={cx('text-[13px] mt-2 num', left < 0 ? 'text-neg font-medium' : 'text-muted')}>{left >= 0 ? `${money(left, { whole: true })} left` : `${money(-left, { whole: true })} over`} · {t.days} days{t.travelers > 1 ? ` · ${t.travelers} travelers` : ''}</p>
                  </>
                )}
              </Link>
            );
          })}
        </section>
      ))}
      {editing && <TripForm trip={editing === 'new' ? null : editing} onClose={() => { setEditing(null); if (sp.get('new')) { sp.delete('new'); setSp(sp, { replace: true }); } }} onSaved={(id) => { setEditing(null); if (editing === 'new') nav(`/trips/${id}`); }} />}
    </div>
  );
}

/* ---------------- Detail ---------------- */
export function TripDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, isLoading } = useApi<TripDetail>(`/trips/${id}`);
  const [edit, setEdit] = useState(false);
  const [plan, setPlan] = useState(false);
  const [del, setDel] = useState(false);
  const [splitting, setSplitting] = useState<SplitTarget | null>(null);
  const attach = useAction(() => api.post<{ attached: number }>(`/trips/${id}/attach`, { from_dates: true }), { onSuccess: (r) => toast.success(r.attached ? `Added ${r.attached} purchases from your trip dates` : 'No loose spending in those dates') });
  const detach = useAction((txId: number) => api.post('/trips/detach', { ids: [txId] }), { success: 'Removed from the trip' });
  const remove = useAction(() => api.del(`/trips/${id}`), { success: 'Trip deleted', onSuccess: () => nav('/trips', { replace: true }) });

  if (isLoading || !data) return <div className="space-y-4 max-w-3xl mx-auto"><Skeleton className="h-10 w-48" /><Skeleton className="h-44" /><Skeleton className="h-64" /></div>;
  const { trip: t } = data;
  const over = data.remaining < 0;
  const pct = data.budget > 0 ? data.spent / data.budget : 0;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <Link to="/trips" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft size={15} />Trips</Link>
      <div className="rounded-[28px] text-white p-6 shadow-card relative overflow-hidden" style={{ background: t.color }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.12em] opacity-80">{t.status === 'active' ? 'ON NOW' : t.status === 'upcoming' ? 'COMING UP' : 'COMPLETED'}</p>
            <h1 className="text-[30px] leading-tight font-semibold tracking-tight mt-1">{t.name}</h1>
            <p className="text-sm opacity-90 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              {t.destination && <span className="inline-flex items-center gap-1"><MapPin size={13} />{t.destination}</span>}
              <span className="inline-flex items-center gap-1"><CalendarRange size={13} />{when(t)}</span>
              {t.travelers > 1 && <span className="inline-flex items-center gap-1"><Users size={13} />{t.travelers}</span>}
            </p>
          </div>
          <button onClick={() => setEdit(true)} className="size-10 rounded-full bg-white/20 grid place-items-center" aria-label="Edit trip"><Pencil size={16} /></button>
        </div>
        <div className="mt-6">
          <p className="text-[11px] font-semibold tracking-[0.12em] opacity-80">{data.budget === 0 ? 'SPENT SO FAR' : over ? 'OVER BUDGET' : 'LEFT TO SPEND'}</p>
          <p className="text-[42px] leading-none font-semibold tracking-tight num mt-1.5">{money(data.budget === 0 ? data.spent : Math.abs(data.remaining), { whole: true })}</p>
          {data.budget > 0 && <p className="text-sm opacity-90 mt-2 num">{money(data.spent, { whole: true })} spent of {money(data.budget, { whole: true })}</p>}
          {data.budget > 0 && <div className="mt-4 h-2.5 rounded-full bg-white/25 overflow-hidden"><div className="h-full rounded-full bg-white transition-[width] duration-700" style={{ width: `${Math.min(1, pct) * 100}%` }} /></div>}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Card className="!p-4"><p className="text-[12px] text-muted font-medium">{data.people.length > 1 ? 'Group total' : 'Per person'}</p><p className="text-lg font-semibold num mt-1">{money(data.people.length > 1 ? data.group_spent : data.per_person, { whole: true })}</p></Card>
        <Card className="!p-4"><p className="text-[12px] text-muted font-medium">Per day</p><p className="text-lg font-semibold num mt-1">{money(data.per_day_actual, { whole: true })}</p>{data.per_day_budget > 0 && <p className="text-[11px] text-subtle num">plan {money(data.per_day_budget, { whole: true })}</p>}</Card>
        <Card className="!p-4"><p className="text-[12px] text-muted font-medium">Length</p><p className="text-lg font-semibold num mt-1">{t.days} days</p></Card>
      </div>

      <SplitSection data={data} onEdit={setSplitting} />

      <Card pad={false}>
        <div className="p-5 pb-2"><SectionTitle title="Budget by category" action={<Button size="sm" onClick={() => setPlan(true)}>{data.lines.some((l) => l.planned > 0) ? 'Edit plan' : 'Plan it out'}</Button>} /></div>
        {data.lines.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Break the budget into flights, lodging, food and more so you can see which part runs hot.</p> : (
          <div className="divide-y divide-line">
            {data.lines.map((l) => (
              <div key={l.category} className="px-5 py-3.5">
                <div className="flex items-center gap-3">
                  <span className="size-9 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><Icon name={CAT_ICON[l.category] ?? 'tag'} size={16} /></span>
                  <p className="flex-1 font-medium">{l.category}</p>
                  <p className="text-sm num"><b>{money(l.spent, { whole: true })}</b><span className="text-muted"> of {money(l.planned, { whole: true })}</span></p>
                </div>
                {l.planned > 0 && <Progress value={l.spent / l.planned} tone={tone(l.spent, l.planned)} className="mt-2.5" height={5} />}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => openQuickAdd('expense', t.id)}>Add expense</Button>
        <Button loading={attach.isPending} onClick={() => attach.mutate()}>Add spending from these dates</Button>
      </div>

      <Card pad={false}>
        <div className="p-5 pb-2"><SectionTitle title="Trip spending" sub={`${data.transactions.length} ${data.transactions.length === 1 ? 'purchase' : 'purchases'}`} /></div>
        {data.transactions.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Nothing yet. Add an expense, or scan a screenshot while you travel and it files itself here.</p> : (
          <div className="divide-y divide-line">
            {data.transactions.map((x) => (
              <div key={x.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1"><p className="font-medium truncate">{x.merchant}</p><p className="text-[13px] text-muted truncate">{fmtDate(x.date)} · {x.account_name}{x.receipts > 0 && <Paperclip size={11} className="inline ml-1.5 -mt-0.5" aria-label="Has a receipt" />}</p></div>
                {x.split > 0 ? <Badge tone="brand">Split</Badge> : <Badge>{x.trip_cat ?? 'Other'}</Badge>}
                <p className={cx('font-semibold num min-w-[5.5rem] whitespace-nowrap text-right', x.amount > 0 && 'text-pos')}>{money(x.amount, { sign: true })}</p>
                {data.people.length > 1 && x.amount < 0 && <button onClick={() => setSplitting({ type: 'tx', tx: x })} className="text-subtle hover:text-brand p-1" aria-label="Split this purchase"><Scissors size={15} /></button>}
                <button onClick={() => detach.mutate(x.id)} className="text-subtle hover:text-ink p-1" aria-label="Remove from trip"><Unlink size={15} /></button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {t.notes && <Card><p className="text-sm whitespace-pre-wrap text-muted">{t.notes}</p></Card>}
      <div className="pt-2"><Button variant="ghost" className="text-neg" icon={<Trash2 size={15} />} onClick={() => setDel(true)}>Delete trip</Button></div>

      {edit && <TripForm trip={t} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {splitting && <SplitModal data={data} target={splitting} onClose={() => setSplitting(null)} />}
      {plan && <PlanLines tripId={t.id} lines={data.lines} onClose={() => setPlan(false)} />}
      <ConfirmModal open={del} onClose={() => setDel(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} danger confirmLabel="Delete trip" title={`Delete ${t.name}?`} body="Your transactions stay. They just stop being part of this trip." />
    </div>
  );
}

/* ---------------- Forms ---------------- */
function TripForm({ trip, onClose, onSaved }: { trip: Trip | null; onClose: () => void; onSaved: (id: number) => void }) {
  const [name, setName] = useState(trip?.name ?? '');
  const [dest, setDest] = useState(trip?.destination ?? '');
  const [start, setStart] = useState(trip?.start_date ?? addDaysISO(todayISO(), 30));
  const [end, setEnd] = useState(trip?.end_date ?? addDaysISO(todayISO(), 37));
  const [people, setPeople] = useState(String(trip?.travelers ?? 1));
  const [budget, setBudget] = useState(trip?.budget ? fromCents(trip.budget).replace(/\.00$/, '') : '');
  const [color, setColor] = useState(trip?.color ?? COLORS[0]);
  const [icon, setIcon] = useState(trip?.icon ?? 'plane');
  const [notes, setNotes] = useState(trip?.notes ?? '');
  const save = useAction(async () => {
    const body = { name: name.trim(), destination: dest.trim(), start_date: start, end_date: end, travelers: Math.max(1, Number(people) || 1), budget: Math.abs(toCents(budget || '0')), color, icon, notes };
    return trip ? api.patch<Trip>(`/trips/${trip.id}`, body) : api.post<Trip>('/trips', body);
  }, { success: 'Saved', onSuccess: (t) => onSaved(t.id) });
  return (
    <Modal open onClose={onClose} title={trip ? 'Edit trip' : 'New trip'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim() || end < start} loading={save.isPending} onClick={() => save.mutate()}>{trip ? 'Save' : 'Create trip'}</Button></>}>
      <div className="space-y-4">
        <Field label="Trip name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Spain" maxLength={60} autoFocus /></Field>
        <Field label="Where (optional)"><Input value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Barcelona and Madrid" maxLength={60} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Leaving"><Input type="date" value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); }} /></Field>
          <Field label="Back" error={end < start ? 'Before the start date' : undefined}><Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Travelers"><Input inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Total budget" hint="You can break it down after."><MoneyInput value={budget} onChange={setBudget} placeholder="5,000" /></Field>
        </div>
        <Field label="Color"><div className="flex gap-2 flex-wrap">{COLORS.map((c) => <button type="button" key={c} onClick={() => setColor(c)} aria-label={c} aria-pressed={color === c} className={cx('size-9 rounded-full', color === c && 'ring-2 ring-offset-2 ring-offset-surface ring-ink/60')} style={{ background: c }} />)}</div></Field>
        <Field label="Icon"><div className="flex gap-2 flex-wrap">{TRIP_ICONS.map((i) => <button type="button" key={i} onClick={() => setIcon(i)} aria-label={i} aria-pressed={icon === i} className={cx('size-10 rounded-full grid place-items-center border', icon === i ? 'bg-pill text-on-pill border-pill' : 'bg-surface-2 border-transparent text-muted')}><Icon name={i} size={17} /></button>)}</div></Field>
        <Field label="Notes (optional)"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} placeholder="Booked through…, who is paying for what" /></Field>
      </div>
    </Modal>
  );
}

function PlanLines({ tripId, lines, onClose }: { tripId: number; lines: TripDetail['lines']; onClose: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(CATS.map((c) => { const p = lines.find((l) => l.category === c)?.planned ?? 0; return [c, p ? fromCents(p).replace(/\.00$/, '') : '']; })));
  const total = CATS.reduce((s, c) => s + Math.abs(toCents(vals[c] || '0')), 0);
  const save = useAction(() => api.put(`/trips/${tripId}/lines`, { lines: CATS.map((c) => ({ category: c, planned: Math.abs(toCents(vals[c] || '0')) })) }), { success: 'Plan saved', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Plan the budget" description="How much do you expect each part to cost? The trip total follows."
      footer={<><span className="mr-auto self-center text-sm text-muted num">Total <b className="text-ink">{money(total, { whole: true })}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save plan</Button></>}>
      <div className="space-y-2.5">
        {CATS.map((c) => (
          <div key={c} className="flex items-center gap-3">
            <span className="size-9 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><Icon name={CAT_ICON[c]} size={16} /></span>
            <span className="flex-1 font-medium text-sm">{c}</span>
            <div className="w-32"><MoneyInput value={vals[c]} onChange={(v) => setVals((x) => ({ ...x, [c]: v }))} placeholder="0" aria-label={`${c} budget`} /></div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
