import { useEffect, useMemo, useState } from 'react';
import { useShowIncome } from '../lib/store';
import { useSearchParams } from 'react-router-dom';
import { Ban, Check, CircleDollarSign, MoreHorizontal, Pause, Pencil, Play, Plus, Repeat, ScanSearch, Trash2, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { useAccounts, useAction, useRecurring, useUpcoming } from '../lib/hooks';
import { dueIn, fmtD, fmtDate, FREQ_LABEL, fromCents, money, parseISO, toCents, todayISO, addDaysISO, daysBetween } from '../lib/format';
import type { Frequency, Recurring as R } from '../lib/types';
import { AccountSelect, CategorySelect, Tabs } from '../components/shared';
import { Avatar, Badge, Button, Card, EmptyState, Field, Input, Menu, Modal, MoneyInput, PageHeader, Segmented, Select, Skeleton, Switch, Textarea, cx } from '../components/ui';

type Tab = 'upcoming' | 'subscriptions' | 'bills' | 'income' | 'inactive';

function weekLabel(date: string): string {
  const diff = daysBetween(date, todayISO());
  if (diff < 0) return 'Overdue';
  if (diff === 0) return 'Today';
  if (diff <= 6) return 'This week';
  if (diff <= 13) return 'Next week';
  const d = parseISO(date), now = new Date();
  if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) return 'Later this month';
  return fmtD(d, d.getFullYear() === now.getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' });
}

export function Recurring() {
  const [sp, setSp] = useSearchParams();
  const { data } = useRecurring();
  const showIncome = useShowIncome();
  const { data: upcomingAll } = useUpcoming(30);
  const upcoming = useMemo(() => (upcomingAll ?? []).filter((u) => showIncome || u.kind !== 'income'), [upcomingAll, showIncome]);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [editing, setEditing] = useState<R | 'new' | null>(null);
  useEffect(() => { if (sp.get('new')) { setEditing('new'); sp.delete('new'); setSp(sp, { replace: true }); } }, [sp, setSp]);

  const patch = useAction((v: { id: number; body: Record<string, unknown> }) => api.patch(`/recurring/${v.id}`, v.body), { success: 'Updated' });
  const paid = useAction((id: number) => api.post(`/recurring/${id}/paid`, { record: true }), { success: 'Marked paid and recorded' });
  const del = useAction((id: number) => api.del(`/recurring/${id}`), { success: 'Removed' });
  const scan = useAction(() => api.post<{ added: number }>('/recurring/detect'), { onSuccess: (r) => import('../lib/store').then((m) => m.toast.success(r.added ? `Found ${r.added} new recurring ${r.added === 1 ? 'item' : 'items'}` : 'No new recurring items found')) });

  const items = data?.items ?? [];
  const active = items.filter((i) => i.status === 'active');
  const subs = active.filter((i) => i.kind === 'subscription').sort((a, b) => a.monthly - b.monthly);
  const bills = active.filter((i) => i.kind === 'bill').sort((a, b) => a.monthly - b.monthly);
  const income = active.filter((i) => i.kind === 'income').sort((a, b) => b.monthly - a.monthly);
  const inactive = items.filter((i) => i.status !== 'active');
  const increases = active.filter((i) => i.kind !== 'income' && (i.price_change ?? 0) > 0);
  const cancelledSavings = inactive.filter((i) => i.status === 'cancelled' && i.kind !== 'income').reduce((s, i) => s - i.yearly, 0);

  const grouped = useMemo(() => {
    const out: { label: string; rows: NonNullable<typeof upcoming> }[] = [];
    for (const u of upcoming) {
      const label = weekLabel(u.date);
      const last = out[out.length - 1];
      if (last?.label === label) last.rows.push(u); else out.push({ label, rows: [u] });
    }
    return out;
  }, [upcoming]);

  const menuFor = (r: R) => [
    { label: 'Edit', icon: <Pencil size={15} />, onClick: () => setEditing(r) },
    r.status === 'active' && { label: 'Mark as paid', icon: <Check size={15} />, onClick: () => paid.mutate(r.id) },
    r.status === 'active' && { label: 'Pause', icon: <Pause size={15} />, onClick: () => patch.mutate({ id: r.id, body: { status: 'paused' } }) },
    r.status === 'active' && r.kind !== 'income' && { label: 'I cancelled this', icon: <Ban size={15} />, onClick: () => patch.mutate({ id: r.id, body: { status: 'cancelled' } }) },
    r.status !== 'active' && { label: 'Reactivate', icon: <Play size={15} />, onClick: () => patch.mutate({ id: r.id, body: { status: 'active' } }) },
    r.kind === 'subscription' && { label: 'Not a subscription (make it a bill)', icon: <CircleDollarSign size={15} />, onClick: () => patch.mutate({ id: r.id, body: { kind: 'bill' } }) },
    r.kind === 'bill' && { label: 'Make it a subscription', icon: <Repeat size={15} />, onClick: () => patch.mutate({ id: r.id, body: { kind: 'subscription' } }) },
    'divider' as const,
    { label: r.auto_detected ? 'Not recurring (dismiss)' : 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: () => del.mutate(r.id) },
  ];

  const Row = ({ r }: { r: R }) => (
    <div className={cx('flex items-center gap-3.5 px-4 sm:px-5 py-3.5', r.status !== 'active' && 'opacity-60')}>
      <Avatar name={r.name} color={r.category_color} size={40} />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-sm truncate">{r.name}{r.auto_detected ? <span title="Found automatically from your transactions" className="ml-1.5 text-[10.5px] align-middle text-brand bg-brand-soft rounded px-1.5 py-0.5 font-semibold">AUTO</span> : null}</p>
        <p className="text-xs text-muted truncate">{FREQ_LABEL[r.frequency]}{r.category_name ? ` · ${r.category_name}` : ''}{r.status === 'active' ? ` · ${r.next_due < todayISO() ? dueIn(r.next_due) : `next ${fmtDate(r.next_due)}`}` : ` · ${r.status}`}</p>
      </div>
      {r.price_change != null && r.price_change !== 0 && (
        <Badge tone={(r.kind === 'income') === (r.price_change > 0) ? 'pos' : 'neg'} className="hidden sm:inline-flex"><TrendingUp size={11} className={r.price_change < 0 ? 'rotate-180' : ''} />{r.price_change > 0 ? '+' : '−'}{money(Math.abs(r.price_change))}</Badge>
      )}
      <div className="text-right">
        <p className={cx('num text-sm font-semibold', r.amount > 0 && 'text-pos')}>{money(r.amount, { sign: true })}</p>
        {r.frequency !== 'monthly' && <p className="text-xs text-muted num">{money(Math.abs(r.monthly))}/mo</p>}
      </div>
      <Menu trigger={<span className="size-9 grid place-items-center rounded-lg text-muted hover:bg-surface-2"><MoreHorizontal size={18} /></span>} items={menuFor(r)} />
    </div>
  );
  const List = ({ rows, empty }: { rows: R[]; empty: string }) => rows.length ? <Card pad={false} className="divide-y divide-line anim-up">{rows.map((r) => <Row key={r.id} r={r} />)}</Card> : <Card><EmptyState icon={<Repeat />} title={empty} /></Card>;

  return (
    <div>
      <PageHeader title="Bills & Subscriptions" sub="Everything that repeats, found automatically and fully editable."
        actions={<><Button size="sm" icon={<ScanSearch size={15} />} loading={scan.isPending} onClick={() => scan.mutate()}>Scan for more</Button><Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => setEditing('new')}>Add</Button></>} />

      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[
              { l: 'Subscriptions', v: data.totals.subscriptions, s: `${subs.length} active · ${money(data.totals.subscriptions * 12, { whole: true })}/yr` },
              { l: 'Bills', v: data.totals.bills, s: `${bills.length} active · ${money(data.totals.bills * 12, { whole: true })}/yr` },
              { l: 'Total fixed costs', v: data.totals.bills + data.totals.subscriptions, s: `${money((data.totals.bills + data.totals.subscriptions) * 12, { whole: true })} a year` },
              ...(showIncome ? [{ l: 'Recurring income', v: data.totals.income, s: 'per month', pos: true }] : []),
            ].map((x, i) => (
              <Card key={x.l} className={cx('anim-up', !showIncome && i === 2 && 'col-span-2 lg:col-span-1')} style={{ animationDelay: `${i * 40}ms` }}>
                <p className="text-[13px] text-muted font-medium">{x.l}</p>
                <p className={cx('text-2xl font-semibold tracking-tight num mt-1.5', x.pos && 'text-pos')}>{money(x.v, { whole: true })}<span className="text-sm text-muted font-normal">/mo</span></p>
                <p className="text-xs text-subtle mt-1">{x.s}</p>
              </Card>
            ))}
          </div>

          {increases.length > 0 && (
            <div className="rounded-2xl border border-neg/25 bg-neg-soft p-4 mb-6 flex items-start gap-3 anim-up">
              <TrendingUp className="text-neg shrink-0 mt-0.5" size={18} />
              <div className="text-sm"><p className="font-medium">{increases.length} {increases.length === 1 ? 'charge has' : 'charges have'} gone up recently</p>
                <p className="text-muted mt-0.5">{increases.slice(0, 4).map((i) => `${i.name} (+${money(i.price_change!)})`).join(' · ')}</p></div>
            </div>
          )}

          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'subscriptions', label: 'Subscriptions', count: subs.length }, { value: 'bills', label: 'Bills', count: bills.length }, ...(showIncome ? [{ value: 'income' as const, label: 'Income', count: income.length }] : []), { value: 'inactive', label: 'Paused & cancelled', count: inactive.length }]} />

          {tab === 'upcoming' && (grouped.length === 0 ? <Card><EmptyState icon={<Repeat />} title="Nothing coming up" body="Add a bill or subscription, or scan your transactions for ones Finance Pro can find." /></Card> : (
            <div className="space-y-6">
              {grouped.map((g) => (
                <section key={g.label} className="anim-up">
                  <h3 className={cx('text-[12px] uppercase tracking-wide font-semibold mb-2 px-1', g.label === 'Overdue' ? 'text-neg' : 'text-subtle')}>{g.label}</h3>
                  <Card pad={false} className="divide-y divide-line">
                    {g.rows.map((u, i) => {
                      const full = items.find((x) => x.id === u.recurring_id);
                      return (
                        <div key={u.recurring_id + u.date + i} className="flex items-center gap-3.5 px-4 sm:px-5 py-3">
                          <div className={cx('w-12 shrink-0 rounded-xl py-1.5 text-center leading-tight', u.overdue ? 'bg-neg-soft text-neg' : 'bg-surface-2')}>
                            <p className="text-[10px] uppercase font-semibold tracking-wide opacity-70">{fmtDate(u.date).split(' ')[0]}</p><p className="text-base font-semibold num">{fmtDate(u.date).split(' ')[1]}</p>
                          </div>
                          <div className="min-w-0 flex-1"><p className="font-medium text-[15px] sm:text-sm truncate">{u.name}</p><p className={cx('text-xs truncate', u.overdue ? 'text-neg' : 'text-muted')}>{dueIn(u.date)} · {FREQ_LABEL[u.frequency]}</p></div>
                          <span className={cx('num text-sm font-semibold shrink-0', u.amount > 0 && 'text-pos')}>{money(u.amount, { sign: true })}</span>
                          {full && u.date === full.next_due && u.kind !== 'income' && <button onClick={() => paid.mutate(u.recurring_id)} disabled={paid.isPending} aria-label={`Mark ${u.name} paid`} title="Mark paid" className="press size-9 -mr-1 rounded-full border border-line grid place-items-center text-muted hover:text-brand hover:border-brand shrink-0"><Check size={16} /></button>}
                        </div>
                      );
                    })}
                  </Card>
                </section>
              ))}
            </div>
          ))}
          {tab === 'subscriptions' && <List rows={[...subs].reverse()} empty="No subscriptions yet" />}
          {tab === 'bills' && <List rows={[...bills].reverse()} empty="No bills yet" />}
          {tab === 'income' && <List rows={income} empty="No recurring income yet" />}
          {tab === 'inactive' && (
            <>
              {cancelledSavings > 0 && <p className="text-sm text-pos font-medium mb-3">Nice. Cancelled items are saving you {money(cancelledSavings, { whole: true })} a year.</p>}
              <List rows={inactive} empty="Nothing paused or cancelled" />
            </>
          )}
        </>
      )}
      <RecurringModal target={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function RecurringModal({ target, onClose }: { target: R | 'new' | null; onClose: () => void }) {
  const showIncome = useShowIncome();
  const item = target && target !== 'new' ? target : null;
  const { data: accts } = useAccounts();
  const [name, setName] = useState(''); const [kind, setKind] = useState<R['kind']>('bill'); const [amount, setAmount] = useState('');
  const [freq, setFreq] = useState<Frequency>('monthly'); const [due, setDue] = useState(todayISO()); const [cat, setCat] = useState<number | null>(null);
  const [acct, setAcct] = useState<number | ''>(''); const [url, setUrl] = useState(''); const [notes, setNotes] = useState(''); const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!target) return;
    if (item) { setName(item.name); setKind(item.kind); setAmount(fromCents(Math.abs(item.amount))); setFreq(item.frequency); setDue(item.next_due); setCat(item.category_id); setAcct(item.account_id ?? ''); setUrl(item.url ?? ''); setNotes(item.notes); setAuto(Boolean(item.auto_post)); }
    else { setName(''); setKind('bill'); setAmount(''); setFreq('monthly'); setDue(addDaysISO(todayISO(), 7)); setCat(null); setAcct(''); setUrl(''); setNotes(''); setAuto(false); }
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(() => {
    const body = { name: name.trim(), kind, amount: Math.abs(toCents(amount)), frequency: freq, next_due: due, category_id: cat, account_id: acct === '' ? null : acct, url: url.trim() || null, notes, auto_post: auto };
    return item ? api.patch(`/recurring/${item.id}`, body) : api.post('/recurring', body);
  }, { success: 'Saved', onSuccess: onClose });
  void accts;
  return (
    <Modal open={Boolean(target)} onClose={onClose} title={item ? 'Edit recurring item' : 'Add bill, subscription or income'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!name.trim() || Math.abs(toCents(amount)) <= 0} onClick={() => save.mutate()}>{item ? 'Save' : 'Add'}</Button></>}>
      <div className="space-y-4">
        <Segmented value={kind} onChange={setKind} options={[{ value: 'bill', label: 'Bill' }, { value: 'subscription', label: 'Subscription' }, ...(showIncome || kind === 'income' ? [{ value: 'income' as const, label: 'Income' }] : [])]} />
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'income' ? 'e.g. Paycheck' : 'e.g. Electric company'} autoFocus maxLength={80} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} placeholder="0.00" /></Field>
          <Field label="Repeats"><Select value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>{Object.entries(FREQ_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Next due"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Category"><CategorySelect value={cat} onChange={setCat} noneLabel="None" /></Field>
        </div>
        <Field label="Paid from"><AccountSelect allowAll allLabel="Not specified" value={acct} onChange={setAcct} /></Field>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3.5">
          <div><p className="text-sm font-medium">Add it to my transactions</p><p className="text-xs text-muted">On each due date the payment is added for you, so you never type it in. Edits can reach this one, earlier ones or later ones.</p></div>
          <Switch checked={auto} onChange={setAuto} label="Add it to my transactions" />
        </div>
        <Field label="Manage link" hint="Where you'd go to change or cancel it."><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" maxLength={200} /></Field>
        <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} /></Field>
      </div>
    </Modal>
  );
}
