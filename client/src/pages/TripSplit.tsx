import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Share2, Trash2, UserPlus, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import { fmtDate, fromCents, money, todayISO, toCents } from '../lib/format';
import { toast } from '../lib/store';
import type { TripDetail, TripExpense } from '../lib/types';
import { Avatar, Badge, Button, Card, Checkbox, Field, Input, Modal, MoneyInput, SectionTitle, Segmented, Select, cx } from '../components/ui';

export const TRIP_PARTS = ['Flights', 'Lodging', 'Food', 'Transport', 'Activities', 'Shopping', 'Other'];
type Mode = 'equal' | 'exact' | 'percent';
export type SplitTarget = { type: 'tx'; tx: TripDetail['transactions'][number] } | { type: 'expense'; e: TripExpense } | { type: 'new' };

const label = (p: { name: string; is_me: number }) => (p.is_me ? 'You' : p.name);

/** Same rule as the server: leftover cents go to the biggest remainders, so shares always add up. */
function allocate(total: number, ids: number[]): Map<number, number> {
  const base = Math.floor(total / Math.max(1, ids.length));
  let left = total - base * ids.length;
  return new Map(ids.map((id) => [id, base + (left-- > 0 ? 1 : 0)]));
}

/** A plain text summary for a group chat. */
const who = (d: TripDetail, id: number, fallback: string) => { const p = d.people.find((x) => x.person_id === id); return p ? (p.is_me ? 'You' : p.name) : fallback; };

export function splitText(d: TripDetail): string {
  const lines = [`${d.trip.name}: who owes whom`];
  if (d.settle.length) for (const s of d.settle) lines.push(`${who(d, s.from, s.from_name)} pays ${who(d, s.to, s.to_name)} ${money(s.amount)}`);
  else lines.push('Everyone is square.');
  lines.push('', `Group total ${money(d.group_spent)}`);
  for (const p of d.people) lines.push(`${p.is_me ? 'Me' : p.name}: paid ${money(p.paid)}, share ${money(p.share)}`);
  return lines.join('\n');
}

/* ------------------------------------------------------------------ people */
export function PeopleModal({ tripId, people, onClose }: { tripId: number; people: TripDetail['people']; onClose: () => void }) {
  const [name, setName] = useState('');
  const add = useAction(() => api.post(`/trips/${tripId}/people`, { name: name.trim() }), { onSuccess: () => setName('') });
  const del = useAction((pid: number) => api.del(`/trips/${tripId}/people/${pid}`));
  return (
    <Modal open onClose={onClose} title="Who is on this trip?" description="Add the people you share costs with. You are included automatically." size="sm" footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <ul className="divide-y divide-line rounded-2xl border border-line mb-4">
        {people.length === 0 && <li className="px-4 py-3 text-sm text-muted">Just you so far.</li>}
        {people.map((p) => (
          <li key={p.person_id} className="flex items-center gap-3 px-4 py-2.5">
            <Avatar name={p.name} size={32} />
            <span className="flex-1 font-medium text-sm">{label(p)}</span>
            {!p.is_me && <button onClick={() => del.mutate(p.person_id)} className="text-subtle hover:text-neg p-1" aria-label={`Remove ${p.name}`}><X size={16} /></button>}
          </li>
        ))}
      </ul>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Sam" maxLength={40} autoFocus />
        <Button type="submit" variant="primary" icon={<UserPlus size={15} />} disabled={!name.trim()} loading={add.isPending}>Add</Button>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ the card on the trip page */
export function SplitSection({ data, onEdit }: { data: TripDetail; onEdit: (t: SplitTarget) => void }) {
  const [people, setPeople] = useState(false);
  const [paying, setPaying] = useState<TripDetail['settle'][number] | null>(null);
  const shared = data.people.length > 1;
  const meId = data.people.find((p) => p.is_me)?.person_id;
  const unsplit = data.transactions.filter((t) => !t.split && t.amount < 0).length;
  const splitAll = useAction(() => api.post<{ split: number }>(`/trips/${data.trip.id}/split-all`, {}), { onSuccess: (r) => toast.success(`Split ${r.split} ${r.split === 1 ? 'purchase' : 'purchases'} equally`) });
  const delPay = useAction((id: number) => api.del(`/trips/${data.trip.id}/payments/${id}`), { success: 'Payment removed' });
  const share = async () => {
    const text = splitText(data);
    try { if ('share' in navigator) { await navigator.share({ text }); return; } } catch (e: any) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast.success('Copied. Paste it into your group chat.'); } catch { toast.error('Could not copy'); }
  };

  if (!shared) {
    return (
      <Card>
        <div className="flex items-start gap-3.5">
          <span className="size-11 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><Users size={20} /></span>
          <div className="flex-1 min-w-0"><p className="font-semibold">Traveling with someone?</p><p className="text-[13px] text-muted mt-0.5">Split dinners and hotels, see who owes whom, and settle up at the end.</p></div>
        </div>
        <Button className="mt-3.5 w-full" onClick={() => setPeople(true)}>Split costs with friends</Button>
        {people && <PeopleModal tripId={data.trip.id} people={data.people} onClose={() => setPeople(false)} />}
      </Card>
    );
  }

  return (
    <Card pad={false}>
      <div className="p-5 pb-2"><SectionTitle title="Splitting" sub={`${data.people.length} people · group total ${money(data.group_spent, { whole: true })}`} action={<Button size="sm" icon={<Users size={14} />} onClick={() => setPeople(true)}>People</Button>} /></div>
      <ul className="divide-y divide-line">
        {data.people.map((p) => (
          <li key={p.person_id} className="flex items-center gap-3 px-5 py-3">
            <Avatar name={p.name} size={36} />
            <div className="min-w-0 flex-1"><p className="font-medium text-sm">{label(p)}</p><p className="text-xs text-muted num">paid {money(p.paid, { whole: true })} · share {money(p.share, { whole: true })}</p></div>
            <span className={cx('num text-sm font-semibold text-right', p.net > 0 ? 'text-pos' : p.net < 0 ? 'text-neg' : 'text-muted')}>
              {p.net > 0 ? `is owed ${money(p.net)}` : p.net < 0 ? `owes ${money(-p.net)}` : 'square'}
            </span>
          </li>
        ))}
      </ul>

      {data.settle.length > 0 && (
        <div className="px-5 py-4 border-t border-line bg-surface-2/50 space-y-2.5">
          <p className="text-[13px] font-semibold">To settle up</p>
          {data.settle.map((s, i) => (
            <div key={i} className="flex items-center gap-3">
              <p className="flex-1 text-sm"><b>{who(data, s.from, s.from_name)}</b> {s.from === meId ? 'pay' : 'pays'} <b>{who(data, s.to, s.to_name)}</b> <span className="num font-semibold">{money(s.amount)}</span></p>
              <Button size="sm" icon={<Check size={14} />} onClick={() => setPaying(s)}>Mark paid</Button>
            </div>
          ))}
        </div>
      )}
      {data.settle.length === 0 && data.expenses.length > 0 && <p className="px-5 py-3 border-t border-line text-sm text-pos font-medium">Everyone is square.</p>}

      <div className="px-5 py-3.5 border-t border-line flex flex-wrap gap-2">
        <Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => onEdit({ type: 'new' })}>Add shared expense</Button>
        {unsplit > 0 && <Button size="sm" loading={splitAll.isPending} onClick={() => splitAll.mutate()}>Split my {unsplit} {unsplit === 1 ? 'purchase' : 'purchases'} equally</Button>}
        <Button size="sm" icon={'share' in navigator ? <Share2 size={14} /> : <Copy size={14} />} onClick={share}>Share summary</Button>
      </div>

      {data.expenses.some((e) => e.tx_id == null) && (
        <div className="border-t border-line">
          <p className="text-[12px] font-semibold text-muted uppercase tracking-wide px-5 pt-3 pb-1">Shared expenses</p>
          {data.expenses.filter((e) => e.tx_id == null).map((e) => (
            <button key={e.id} onClick={() => onEdit({ type: 'expense', e })} className="press w-full flex items-center gap-3 px-5 py-2.5 text-left">
              <div className="min-w-0 flex-1"><p className="font-medium text-sm truncate">{e.merchant}</p><p className="text-xs text-muted truncate">{fmtDate(e.date)} · paid by {e.paid_by_name} · {e.trip_cat}</p></div>
              <span className="num text-sm font-semibold">{money(e.amount)}</span>
            </button>
          ))}
        </div>
      )}

      {data.payments.length > 0 && (
        <div className="px-5 pb-4 pt-1 border-t border-line">
          <p className="text-[12px] font-semibold text-muted uppercase tracking-wide mt-3 mb-1.5">Payments between you</p>
          {data.payments.map((p) => (
            <div key={p.id} className="flex items-center gap-2 text-sm py-1">
              <span className="flex-1 truncate">{who(data, p.from_person, p.from_name)} paid {who(data, p.to_person, p.to_name)}<span className="text-muted"> · {fmtDate(p.date)}</span></span>
              <span className="num font-medium">{money(p.amount)}</span>
              <button onClick={() => delPay.mutate(p.id)} className="text-subtle hover:text-neg p-1" aria-label="Remove payment"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}
      {people && <PeopleModal tripId={data.trip.id} people={data.people} onClose={() => setPeople(false)} />}
      {paying && <PayModal data={data} s={paying} onClose={() => setPaying(null)} />}
    </Card>
  );
}

function PayModal({ data, s, onClose }: { data: TripDetail; s: TripDetail['settle'][number]; onClose: () => void }) {
  const [amount, setAmount] = useState(fromCents(s.amount));
  const [date, setDate] = useState(todayISO());
  const save = useAction(() => api.post(`/trips/${data.trip.id}/payments`, { from_person: s.from, to_person: s.to, amount: Math.abs(toCents(amount)), date }), { success: 'Payment recorded', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`${who(data, s.from, s.from_name)} paid ${who(data, s.to, s.to_name)}`} description="Record it once the money has actually moved, by cash, Venmo, Zelle or however you do it." size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={Math.abs(toCents(amount)) <= 0} onClick={() => save.mutate()}>Record payment</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ split one expense */
export function SplitModal({ data, target, onClose }: { data: TripDetail; target: SplitTarget; onClose: () => void }) {
  const { people, trip } = data;
  const existing = target.type === 'expense' ? target.e : target.type === 'tx' ? data.expenses.find((e) => e.tx_id === target.tx.id) : undefined;
  const linked = target.type === 'tx' || (target.type === 'expense' && target.e.tx_id != null);
  const me = people.find((p) => p.is_me)?.person_id ?? people[0]?.person_id;

  const [merchant, setMerchant] = useState(target.type === 'tx' ? target.tx.merchant : target.type === 'expense' ? target.e.merchant : '');
  const [amount, setAmount] = useState(target.type === 'tx' ? fromCents(-target.tx.amount) : target.type === 'expense' ? fromCents(target.e.amount) : '');
  const [date, setDate] = useState(target.type === 'tx' ? target.tx.date : target.type === 'expense' ? target.e.date : todayISO());
  const [paidBy, setPaidBy] = useState<number>(existing?.paid_by ?? me);
  const [part, setPart] = useState(existing?.trip_cat ?? (target.type === 'tx' ? target.tx.trip_cat ?? 'Other' : 'Other'));
  const [mode, setMode] = useState<Mode>(existing?.mode ?? 'equal');
  const [picked, setPicked] = useState<Set<number>>(new Set(existing ? existing.shares.map((s) => s.person_id) : people.map((p) => p.person_id)));
  const [vals, setVals] = useState<Record<number, string>>({});

  const total = Math.abs(toCents(amount || '0'));
  const ids = people.filter((p) => picked.has(p.person_id)).map((p) => p.person_id);
  const equal = useMemo(() => allocate(total, ids), [total, ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start the typed amounts or percents from what the split already is.
  useEffect(() => {
    if (mode === 'exact') setVals((v) => Object.fromEntries(ids.map((id) => [id, v[id] ?? fromCents(existing?.shares.find((s) => s.person_id === id)?.amount ?? equal.get(id) ?? 0)])));
    if (mode === 'percent') setVals((v) => Object.fromEntries(ids.map((id) => [id, v[id] ?? String(Math.round(((existing?.shares.find((s) => s.person_id === id)?.amount ?? equal.get(id) ?? 0) / Math.max(1, total)) * 1000) / 10)])));
  }, [mode, ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const typed = ids.reduce((s, id) => s + (mode === 'percent' ? Number(vals[id] || 0) : Math.abs(toCents(vals[id] || '0'))), 0);
  const ok = total > 0 && ids.length > 0 && (mode === 'equal' || (mode === 'exact' ? typed === total : Math.abs(typed - 100) < 0.05)) && (linked || merchant.trim().length > 0);

  const split = { mode, people: ids.map((id) => ({ person_id: id, ...(mode === 'equal' ? {} : { value: mode === 'percent' ? Number(vals[id] || 0) : Math.abs(toCents(vals[id] || '0')) }) })) };
  const save = useAction(async () => {
    if (target.type === 'tx') return api.post(`/trips/${trip.id}/split-tx`, { tx_id: target.tx.id, split, trip_cat: part });
    if (target.type === 'expense') return api.patch(`/trips/${trip.id}/expenses/${target.e.id}`, { split, trip_cat: part, ...(linked ? {} : { merchant: merchant.trim(), amount: total, date, paid_by: paidBy }) });
    return api.post(`/trips/${trip.id}/expenses`, { merchant: merchant.trim(), amount: total, date, paid_by: paidBy, trip_cat: part, split });
  }, { success: 'Saved', onSuccess: onClose });
  const remove = useAction(() => (target.type === 'tx' ? api.del(`/trips/${trip.id}/split-tx/${target.tx.id}`) : api.del(`/trips/${trip.id}/expenses/${(target as { e: TripExpense }).e.id}`)), { success: linked ? 'No longer split' : 'Expense removed', onSuccess: onClose });

  return (
    <Modal open onClose={onClose} title={target.type === 'new' ? 'Shared expense' : linked ? `Split ${merchant}` : merchant}
      description={target.type === 'new' ? 'For something a friend paid, or a cost that never touched your accounts.' : linked ? 'You paid, so the others owe you their share.' : undefined}
      footer={<>{existing && <Button variant="ghost" className="text-neg mr-auto" loading={remove.isPending} onClick={() => remove.mutate()}>{linked ? 'Stop splitting' : 'Delete'}</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ok} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        {!linked && (
          <>
            <Field label="What was it"><Input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Hotel, taxi, dinner…" maxLength={80} autoFocus={target.type === 'new'} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Total"><MoneyInput value={amount} onChange={setAmount} placeholder="0.00" /></Field>
              <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            </div>
            <Field label="Who paid"><Select value={paidBy} onChange={(e) => setPaidBy(Number(e.target.value))}>{people.map((p) => <option key={p.person_id} value={p.person_id}>{label(p)}</option>)}</Select></Field>
          </>
        )}
        {linked && <div className="rounded-2xl bg-surface-2 px-4 py-3 flex items-baseline justify-between"><span className="text-sm text-muted">Total</span><span className="num text-lg font-semibold">{money(total)}</span></div>}
        <Field label="Part of the trip"><Select value={part} onChange={(e) => setPart(e.target.value)}>{TRIP_PARTS.map((c) => <option key={c}>{c}</option>)}</Select></Field>

        <div>
          <p className="text-[13px] font-medium mb-1.5">Split</p>
          <Segmented value={mode} onChange={setMode} options={[{ value: 'equal', label: 'Equally' }, { value: 'exact', label: 'By amount' }, { value: 'percent', label: 'By percent' }]} />
        </div>
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {people.map((p) => {
            const on = picked.has(p.person_id);
            return (
              <li key={p.person_id} className="flex items-center gap-3 px-4 py-2.5 min-h-[3.25rem]">
                <Checkbox checked={on} onChange={(v) => setPicked((s) => { const n = new Set(s); v ? n.add(p.person_id) : n.delete(p.person_id); return n; })} />
                <span className={cx('flex-1 text-sm font-medium', !on && 'text-subtle')}>{label(p)}</span>
                {on && mode === 'equal' && <span className="num text-sm font-semibold">{money(equal.get(p.person_id) ?? 0)}</span>}
                {on && mode === 'exact' && <div className="w-28"><MoneyInput value={vals[p.person_id] ?? ''} onChange={(v) => setVals((x) => ({ ...x, [p.person_id]: v }))} aria-label={`${p.name} amount`} /></div>}
                {on && mode === 'percent' && <div className="w-24 relative"><Input inputMode="decimal" value={vals[p.person_id] ?? ''} onChange={(e) => setVals((x) => ({ ...x, [p.person_id]: e.target.value.replace(/[^0-9.]/g, '') }))} className="pr-7 text-right" aria-label={`${p.name} percent`} /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted text-sm">%</span></div>}
              </li>
            );
          })}
        </ul>
        {mode === 'exact' && ids.length > 0 && <p className={cx('text-sm num', typed === total ? 'text-pos' : 'text-neg')}>{typed === total ? 'Adds up.' : typed < total ? `${money(total - typed)} left to assign` : `${money(typed - total)} too much`}</p>}
        {mode === 'percent' && ids.length > 0 && <p className={cx('text-sm num', Math.abs(typed - 100) < 0.05 ? 'text-pos' : 'text-neg')}>{Math.abs(typed - 100) < 0.05 ? 'Adds up to 100.' : `${Math.round(typed * 10) / 10}% so far, needs 100`}</p>}
        {ids.length === 0 && <p className="text-sm text-neg">Pick at least one person.</p>}
        {linked && existing === undefined && <Badge tone="brand">You paid. The others will owe you.</Badge>}
      </div>
    </Modal>
  );
}
