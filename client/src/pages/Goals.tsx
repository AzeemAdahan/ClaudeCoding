import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MoreHorizontal, Pencil, PiggyBank, Plus, Target, Trash2, Check } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useGoals } from '../lib/hooks';
import { fmtDate, fromCents, money, toCents } from '../lib/format';
import type { Goal } from '../lib/types';
import { Icon, ICON_CHOICES } from '../lib/icons';
import { Badge, Button, Card, ColorPicker, ConfirmModal, EmptyState, Field, Input, Menu, Modal, MoneyInput, PageHeader, Skeleton, cx } from '../components/ui';

function Ring({ value, color, children }: { value: number; color: string; children: React.ReactNode }) {
  const r = 46, c = 2 * Math.PI * r;
  return (
    <div className="relative size-28 shrink-0">
      <svg viewBox="0 0 112 112" className="-rotate-90"><circle cx="56" cy="56" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="10" />
        <circle cx="56" cy="56" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} style={{ transition: 'stroke-dashoffset .9s cubic-bezier(.2,.7,.2,1)' }} /></svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export function Goals() {
  const [sp, setSp] = useSearchParams();
  const { data } = useGoals();
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const [adding, setAdding] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState<Goal | null>(null);
  useEffect(() => { if (sp.get('new')) { setEditing('new'); sp.delete('new'); setSp(sp, { replace: true }); } }, [sp, setSp]);
  const del = useAction((id: number) => api.del(`/goals/${id}`), { success: 'Goal deleted', onSuccess: () => setDeleting(null) });
  const archive = useAction((v: { id: number; archived: boolean }) => api.patch(`/goals/${v.id}`, { archived: v.archived }), { success: 'Updated' });
  const active = data?.filter((g) => !g.archived) ?? [];
  const done = data?.filter((g) => g.archived) ?? [];

  return (
    <div>
      <PageHeader title="Goals" sub="Save for the things that matter, and see how you're tracking." actions={<Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={() => setEditing('new')}>New goal</Button>} />
      {!data ? <Skeleton className="h-64" /> : active.length === 0 ? (
        <Card><EmptyState icon={<Target />} title="No goals yet" body="An emergency fund, a trip, a new laptop. Set a target and a date and Finance Pro shows what to save each month." action={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>Create a goal</Button>} /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {active.map((g, i) => (
            <Card key={g.id} className="anim-up flex flex-col" style={{ animationDelay: `${i * 40}ms` }}>
              <div className="flex items-start gap-4">
                <Ring value={g.progress} color={g.color}><div className="text-center"><p className="text-xl font-semibold num">{Math.round(g.progress * 100)}%</p></div></Ring>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold flex items-center gap-2"><span className="size-7 rounded-lg grid place-items-center text-white shrink-0" style={{ background: g.color }}><Icon name={g.icon} size={14} /></span><span className="truncate">{g.name}</span></p>
                    <Menu trigger={<span className="size-8 -mr-1 grid place-items-center rounded-lg text-muted hover:bg-surface-2"><MoreHorizontal size={17} /></span>}
                      items={[{ label: 'Edit', icon: <Pencil size={15} />, onClick: () => setEditing(g) }, { label: 'Mark complete', icon: <Check size={15} />, onClick: () => archive.mutate({ id: g.id, archived: true }) }, 'divider', { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: () => setDeleting(g) }]} />
                  </div>
                  <p className="num text-2xl font-semibold tracking-tight mt-2">{money(g.saved, { whole: true })}</p>
                  <p className="text-[13px] text-muted">of {money(g.target, { whole: true })}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {g.target_date && <Badge>{g.remaining > 0 ? `By ${fmtDate(g.target_date, { year: true })}` : 'Reached'}</Badge>}
                {g.monthly_needed != null && g.remaining > 0 && <Badge tone="brand">Save {money(g.monthly_needed, { whole: true })}/mo</Badge>}
                {g.remaining === 0 && <Badge tone="pos">Goal reached 🎉</Badge>}
              </div>
              <div className="mt-auto pt-4"><Button size="sm" className="w-full" icon={<PiggyBank size={15} />} onClick={() => setAdding(g)}>Add or withdraw</Button></div>
            </Card>
          ))}
        </div>
      )}
      {done.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[15px] font-semibold mb-3">Completed</h2>
          <Card pad={false} className="divide-y divide-line">{done.map((g) => (
            <div key={g.id} className="flex items-center gap-3 px-5 py-3"><span className="size-8 rounded-lg grid place-items-center text-white" style={{ background: g.color }}><Icon name={g.icon} size={15} /></span><span className="flex-1 text-sm font-medium">{g.name}</span><span className="num text-sm text-muted">{money(g.saved, { whole: true })}</span><Button size="sm" variant="ghost" onClick={() => archive.mutate({ id: g.id, archived: false })}>Reopen</Button></div>))}</Card>
        </section>
      )}
      <GoalModal target={editing} onClose={() => setEditing(null)} />
      <ContributeModal goal={adding} onClose={() => setAdding(null)} />
      <ConfirmModal open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={() => del.mutate(deleting!.id)} loading={del.isPending} danger confirmLabel="Delete goal" title={`Delete “${deleting?.name}”?`} body="Your accounts and transactions aren't affected." />
    </div>
  );
}

export function GoalModal({ target, onClose }: { target: Goal | 'new' | null; onClose: () => void }) {
  const goal = target && target !== 'new' ? target : null;
  const [name, setName] = useState(''); const [amount, setAmount] = useState(''); const [saved, setSaved] = useState(''); const [date, setDate] = useState('');
  const [color, setColor] = useState('#257de0'); const [icon, setIcon] = useState('target');
  useEffect(() => {
    if (!target) return;
    if (goal) { setName(goal.name); setAmount(fromCents(goal.target)); setSaved(''); setDate(goal.target_date ?? ''); setColor(goal.color); setIcon(goal.icon); }
    else { setName(''); setAmount(''); setSaved(''); setDate(''); setColor('#257de0'); setIcon('target'); }
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(() => {
    const body = { name: name.trim(), target: toCents(amount), target_date: date || null, color, icon };
    return goal ? api.patch(`/goals/${goal.id}`, body) : api.post('/goals', { ...body, saved: saved ? toCents(saved) : 0 });
  }, { success: 'Goal saved', onSuccess: onClose });
  return (
    <Modal open={Boolean(target)} onClose={onClose} title={goal ? 'Edit goal' : 'New goal'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!name.trim() || toCents(amount) <= 0} onClick={() => save.mutate()}>{goal ? 'Save' : 'Create goal'}</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency fund" autoFocus maxLength={60} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Target amount"><MoneyInput value={amount} onChange={setAmount} placeholder="5,000" /></Field>
          {!goal ? <Field label="Already saved"><MoneyInput value={saved} onChange={setSaved} placeholder="0" /></Field> : <Field label="Target date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        </div>
        {!goal && <Field label="Target date" hint="Optional. Finance Pro works out how much to save each month."><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        <Field label="Color"><ColorPicker value={color} onChange={setColor} /></Field>
        <Field label="Icon"><div className="flex flex-wrap gap-1.5">{['target', 'plane', 'laptop', 'home', 'car', 'shield', 'gift', 'piggy-bank', 'heart', 'graduation-cap', 'palm', 'gem', 'bike', 'camera'].filter((i) => ICON_CHOICES.includes(i)).map((i) => (
          <button key={i} type="button" onClick={() => setIcon(i)} aria-label={i} className={cx('size-9 rounded-lg grid place-items-center border transition-colors', icon === i ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted hover:bg-surface-2')}><Icon name={i} size={17} /></button>))}</div></Field>
      </div>
    </Modal>
  );
}

export function ContributeModal({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const [amount, setAmount] = useState(''); const [mode, setMode] = useState<'add' | 'withdraw'>('add'); const [note, setNote] = useState('');
  useEffect(() => { if (goal) { setAmount(''); setNote(''); setMode('add'); } }, [goal]);
  const save = useAction(() => api.post(`/goals/${goal!.id}/entries`, { amount: (mode === 'add' ? 1 : -1) * toCents(amount), note }), { success: 'Updated', onSuccess: onClose });
  return (
    <Modal open={Boolean(goal)} onClose={onClose} title={goal ? `Update ${goal.name}` : ''} size="sm" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={toCents(amount) <= 0} onClick={() => save.mutate()}>{mode === 'add' ? 'Add to goal' : 'Withdraw'}</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">{(['add', 'withdraw'] as const).map((m) => <button key={m} onClick={() => setMode(m)} className={cx('h-8 rounded-lg text-sm font-medium capitalize', mode === m ? 'bg-surface shadow-card' : 'text-muted')}>{m}</button>)}</div>
        <Field label="Amount"><MoneyInput autoFocus value={amount} onChange={setAmount} placeholder="0.00" /></Field>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={100} /></Field>
      </div>
    </Modal>
  );
}
