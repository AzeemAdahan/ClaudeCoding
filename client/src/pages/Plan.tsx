import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, ChevronRight, Flame, Inbox, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { usePlan, useGoals, useInsights } from '../lib/hooks';
import { addDaysISO, fmtDate, money, toCents, fromCents, todayISO } from '../lib/format';
import { toast, useShowIncome } from '../lib/store';
import { Icon, ICON_CHOICES } from '../lib/icons';
import type { PlanRow, PlanItem, Priority } from '../lib/types';
import { BackupBanner } from '../components/BackupBanner';
import { WeekRecap } from '../components/WeekRecap';
import { Button, ConfirmModal, Field, Input, Modal, MoneyInput, Progress, Segmented, Select, Skeleton, cx } from '../components/ui';

const GROUP_LABEL: Record<string, string> = { bills: 'Bills', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', anytime: 'Anytime' };
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function greeting(date: string, today: string) {
  if (date !== today) return fmtDate(date, { weekday: true }).toUpperCase();
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();
}

function priorityLine(p: Priority): string {
  const d = p.detail;
  if (d.kind === 'goal') return `${money(d.saved, { whole: true })} of ${money(d.target, { whole: true })}`;
  if (d.kind === 'budget') return `${money(d.spent, { whole: true })} of ${money(d.budget, { whole: true })} spent`;
  return `${d.count} due, ${money(d.total, { whole: true })}`;
}

export function Plan() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [date, setDate] = useState<string | undefined>();
  const showIncome = useShowIncome();
  const { data: planData, isLoading } = usePlan(date);
  const data = useMemo(() => planData && (showIncome ? planData : { ...planData, groups: planData.groups.map((g) => ({ ...g, items: g.items.filter((r) => r.kind !== 'income') })).filter((g) => g.items.length) }), [planData, showIncome]);
  const { data: insights } = useInsights();
  const [editing, setEditing] = useState<PlanItem | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });

  const toggle = async (row: PlanRow) => {
    if (!data || busy) return;
    setBusy(row.key);
    try {
      if (row.source === 'bill') {
        if (row.done) return;
        await api.post(`/recurring/${row.id}/paid`, { record: true });
        toast.success(row.kind === 'income' ? 'Paycheck logged' : 'Bill paid and recorded');
      } else {
        await api.post('/plan/check', { item_id: row.id, date: data.date, done: !row.done });
      }
      await refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const openEdit = async (row: PlanRow) => {
    if (row.source === 'bill') { nav('/recurring'); return; }
    try {
      const list = await api.get<PlanItem[]>('/plan/items');
      const it = list.find((x) => x.id === row.id);
      if (it) setEditing(it);
    } catch (e) { toast.error((e as Error).message); }
  };

  if (isLoading || !data) return <div className="space-y-4"><Skeleton className="h-10 w-48" /><Skeleton className="h-20" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;

  const isToday = data.date === data.today;
  const pct = data.stats.total ? data.stats.done / data.stats.total : 0;

  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-4">
      <header className="flex items-end justify-between gap-3 pt-1">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.12em] text-subtle">{greeting(data.date, data.today)}</p>
          <h1 className="text-[32px] leading-tight font-semibold tracking-tight">Your plan</h1>
        </div>
        {data.streak > 0 && (
          <div className="flex items-center gap-1.5 rounded-full bg-warn-soft text-warn px-3 h-8 text-sm font-semibold" title="Days in a row you finished everything">
            <Flame size={15} /> <span className="num">{data.streak}</span> day{data.streak === 1 ? '' : 's'}
          </div>
        )}
      </header>

      <BackupBanner />

      {/* Week strip */}
      <div className="grid grid-cols-7 gap-1.5" role="tablist" aria-label="Week">
        {data.days.map((d, i) => {
          const sel = d.date === data.date, full = d.total > 0 && d.done === d.total, isT = d.date === data.today;
          return (
            <button key={d.date} role="tab" aria-selected={sel} onClick={() => setDate(d.date === data.today ? undefined : d.date)}
              className={cx('press flex flex-col items-center gap-1 rounded-[20px] py-2.5 transition-colors', sel ? 'bg-pill text-on-pill shadow-card' : 'bg-surface border border-line hover:bg-surface-2')}>
              <span className={cx('text-[11px] font-medium', sel ? 'opacity-70' : 'text-subtle')}>{DOW[i]}</span>
              <span className={cx('text-[17px] font-semibold num', isT && !sel && 'text-brand')}>{Number(d.date.slice(8))}</span>
              <span className="h-1.5 flex items-center gap-0.5">
                {full ? <span className={cx('size-1.5 rounded-full', sel ? 'bg-on-pill' : 'bg-brand')} />
                  : d.bills > 0 ? <span className={cx('size-1.5 rounded-full', sel ? 'bg-on-pill/70' : 'bg-warn')} />
                  : d.total > 0 ? <span className={cx('size-1.5 rounded-full', sel ? 'bg-on-pill/40' : 'bg-line')} /> : null}
              </span>
            </button>
          );
        })}
      </div>
      {!isToday && <button onClick={() => setDate(undefined)} className="text-sm text-brand font-medium -mt-2">Back to today</button>}

      {/* Review inbox */}
      {data.review > 0 && (
        <Link to="/transactions?review=1" className="press flex items-center gap-3 rounded-[22px] bg-brand-soft border border-line p-4">
          <span className="size-10 rounded-full bg-surface grid place-items-center text-brand"><Inbox size={18} /></span>
          <span className="flex-1 min-w-0">
            <span className="block font-semibold">{data.review} to review</span>
            <span className="block text-sm text-muted">Captured from your phone. Confirm or fix them.</span>
          </span>
          <ChevronRight size={18} className="text-subtle" />
        </Link>
      )}

      {/* Priorities */}
      {isToday && data.priorities.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-muted px-1">Top priorities</h2>
          {data.priorities.map((p) => (
            <Link key={p.n} to={p.to} className="press block rounded-[22px] bg-surface border border-line shadow-card p-4">
              <div className="flex items-center gap-3">
                <span className="size-8 rounded-full bg-pill text-on-pill grid place-items-center text-sm font-semibold shrink-0">{p.n}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold leading-snug truncate">{p.title}</p>
                  <p className="text-sm text-muted num">{priorityLine(p)}</p>
                </div>
                <ChevronRight size={18} className="text-subtle shrink-0" />
              </div>
              {p.progress != null && <Progress value={p.progress} tone={p.tone === 'bad' ? 'neg' : p.tone === 'warn' ? 'warn' : 'brand'} className="mt-3" height={6} />}
            </Link>
          ))}
        </section>
      )}

      {/* Safe to spend */}
      {isToday && data.safe.mode !== 'none' && (
        <div className="rounded-[22px] bg-pill text-on-pill p-5 shadow-card">
          <p className="text-[11px] font-semibold tracking-[0.12em] opacity-70">SAFE TO SPEND TODAY</p>
          <p className="text-[34px] font-semibold tracking-tight num leading-tight mt-1">{money(Math.max(0, data.safe.per_day), { whole: true })}</p>
          <p className="text-sm opacity-80 mt-1 num">
            {data.safe.left >= 0 ? `${money(data.safe.left, { whole: true })} left for ${data.safe.days_left} more day${data.safe.days_left === 1 ? '' : 's'}` : `${money(-data.safe.left, { whole: true })} over for the month`}
            {data.safe.mode === 'average' ? ' (based on your usual spending)' : ''}
          </p>
        </div>
      )}

      {isToday && <WeekRecap />}

      {/* Progress summary */}
      {data.stats.total > 0 && (
        <div className="flex items-center gap-3 px-1">
          <span className="text-sm font-semibold num">{data.stats.done} of {data.stats.total} done</span>
          <Progress value={pct} className="flex-1" height={6} />
        </div>
      )}

      {/* Checklist */}
      {data.groups.length === 0 ? (
        <div className="rounded-[22px] bg-surface border border-line p-8 text-center">
          <Sparkles className="mx-auto text-brand" />
          <p className="font-semibold mt-3">Nothing planned</p>
          <p className="text-sm text-muted mt-1">Add a daily check, a weekly saving move, or a one-time task.</p>
        </div>
      ) : data.groups.map((g) => (
        <section key={g.key} className="space-y-2">
          <h2 className="text-sm font-semibold text-muted px-1">{GROUP_LABEL[g.key] ?? g.key}</h2>
          <div className="rounded-[22px] bg-surface border border-line shadow-card divide-y divide-line overflow-hidden">
            {g.items.map((row) => <Row key={row.key} row={row} busy={busy === row.key} onToggle={() => toggle(row)} onOpen={() => openEdit(row)} />)}
          </div>
        </section>
      ))}

      <Button variant="secondary" className="w-full" size="lg" icon={<Plus size={17} />} onClick={() => setEditing('new')}>Add to plan</Button>

      {/* Insights */}
      {isToday && insights && insights.length > 0 && (
        <section className="space-y-2.5 pt-2">
          <h2 className="text-sm font-semibold text-muted px-1">Worth knowing</h2>
          {insights.slice(0, 4).map((i) => {
            const body = (
              <div className="flex gap-3 rounded-[22px] bg-surface border border-line p-4">
                <span className={cx('size-10 rounded-full grid place-items-center shrink-0', i.tone === 'good' ? 'bg-pos-soft text-pos' : i.tone === 'warn' ? 'bg-warn-soft text-warn' : i.tone === 'bad' ? 'bg-neg-soft text-neg' : 'bg-brand-soft text-brand')}>
                  {i.tone === 'bad' || i.tone === 'warn' ? <AlertCircle size={18} /> : <Icon name={i.icon} size={18} />}
                </span>
                <div className="min-w-0"><p className="font-semibold leading-snug">{i.title}</p><p className="text-sm text-muted mt-0.5">{i.body}</p></div>
              </div>
            );
            return i.to ? <Link key={i.id} to={i.to} className="press block">{body}</Link> : <div key={i.id}>{body}</div>;
          })}
        </section>
      )}

      {editing && <ItemSheet item={editing === 'new' ? null : editing} date={data.date} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
    </div>
  );
}

function Row({ row, busy, onToggle, onOpen }: { row: PlanRow; busy: boolean; onToggle: () => void; onOpen: () => void }) {
  const sub = row.source === 'bill'
    ? `${row.kind === 'income' ? 'Paycheck' : 'Bill'} · ${money(Math.abs(row.amount ?? 0))}${row.overdue ? ' · overdue' : ''}`
    : [row.goal_id && row.amount ? `Saves ${money(row.amount)}` : row.note, row.overdue ? 'overdue' : '', row.period === 'weekly' ? 'weekly' : row.period === 'monthly' ? 'monthly' : ''].filter(Boolean).join(' · ');
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <button onClick={onToggle} disabled={busy || (row.source === 'bill' && row.done)} aria-pressed={row.done} aria-label={(row.done ? 'Done: ' : 'Mark done: ') + row.title}
        className={cx('size-7 rounded-full border-2 grid place-items-center shrink-0 transition-colors', row.done ? 'bg-brand border-brand text-on-brand' : 'border-line hover:border-brand')}>
        {row.done && <Check size={15} strokeWidth={3} className="check-pop" />}
      </button>
      <button onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3 text-left">
        <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><Icon name={row.icon} size={18} /></span>
        <span className="flex-1 min-w-0">
          <span className={cx('block font-medium leading-snug truncate', row.done && 'text-subtle line-through decoration-1')}>{row.title}</span>
          {sub && <span className={cx('block text-[13px] truncate num', row.overdue && !row.done ? 'text-neg' : 'text-muted')}>{sub}</span>}
        </span>
        <ChevronRight size={17} className="text-subtle shrink-0" />
      </button>
    </div>
  );
}

function ItemSheet({ item, date, onClose, onSaved }: { item: PlanItem | null; date: string; onClose: () => void; onSaved: () => void }) {
  const { data: goals } = useGoals();
  const [title, setTitle] = useState(item?.title ?? '');
  const [note, setNote] = useState(item?.note ?? '');
  const [icon, setIcon] = useState(item?.icon ?? 'check');
  const [period, setPeriod] = useState<PlanItem['period']>(item?.period ?? 'daily');
  const [day, setDay] = useState<number>(item?.day ?? (period === 'monthly' ? 1 : 0));
  const [due, setDue] = useState(item?.due_date ?? (date >= todayISO() ? date : todayISO()));
  const [tod, setTod] = useState(item?.time_of_day ?? 'anytime');
  const [goalId, setGoalId] = useState<number | ''>(item?.goal_id ?? '');
  const [amount, setAmount] = useState(item?.amount ? fromCents(item.amount) : '');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const goalList = useMemo(() => goals ?? [], [goals]);

  const save = async () => {
    if (!title.trim()) { toast.error('Give it a name'); return; }
    setBusy(true);
    const body = {
      title: title.trim(), note: note.trim(), icon, period, time_of_day: tod,
      day: period === 'daily' || period === 'once' ? null : period === 'weekly' ? day : Math.min(31, Math.max(1, day)),
      due_date: period === 'once' ? due : null,
      goal_id: goalId === '' ? null : goalId, amount: goalId !== '' && amount ? Math.abs(toCents(amount)) : null,
    };
    try {
      if (item) await api.patch(`/plan/items/${item.id}`, body); else await api.post('/plan/items', body);
      onSaved();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  const del = async () => { if (!item) return; setBusy(true); try { await api.del(`/plan/items/${item.id}`); onSaved(); } catch (e) { toast.error((e as Error).message); setBusy(false); } };

  return (
    <>
      <Modal open onClose={onClose} title={item ? 'Edit item' : 'Add to your plan'}
        footer={<>{item && <Button variant="ghost" icon={<Trash2 size={15} />} className="mr-auto text-neg" onClick={() => setConfirmDel(true)}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
        <div className="space-y-4">
          <Field label="What is it?"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Log today's spending" maxLength={80} autoFocus /></Field>
          <Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Two minutes, before bed" maxLength={80} /></Field>
          <Field label="How often">
            <Segmented value={period} onChange={(v) => { setPeriod(v); if (v === 'monthly' && !day) setDay(1); }} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }, { value: 'once', label: 'Once' }]} />
          </Field>
          {period === 'weekly' && <Field label="On"><Select value={day} onChange={(e) => setDay(Number(e.target.value))}>{WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}</Select></Field>}
          {period === 'monthly' && <Field label="Day of the month"><Input type="number" min={1} max={31} value={day || 1} onChange={(e) => setDay(Number(e.target.value))} /></Field>}
          {period === 'once' && <Field label="Date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
          <Field label="Time of day"><Segmented value={tod} onChange={setTod} options={[{ value: 'morning', label: 'Morning' }, { value: 'afternoon', label: 'Afternoon' }, { value: 'evening', label: 'Evening' }, { value: 'anytime', label: 'Anytime' }]} /></Field>
          {goalList.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Saves toward" hint="Checking it adds to the goal"><Select value={goalId} onChange={(e) => setGoalId(e.target.value ? Number(e.target.value) : '')}><option value="">No goal</option>{goalList.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select></Field>
              {goalId !== '' && <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} placeholder="50" /></Field>}
            </div>
          )}
          <Field label="Icon">
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {['check', ...ICON_CHOICES.filter((n) => n !== 'check')].slice(0, 40).map((n) => (
                <button key={n} type="button" onClick={() => setIcon(n)} aria-label={n} aria-pressed={icon === n}
                  className={cx('size-9 rounded-full grid place-items-center border', icon === n ? 'bg-pill text-on-pill border-pill' : 'bg-surface-2 border-transparent text-muted hover:text-ink')}><Icon name={n} size={16} /></button>
              ))}
            </div>
          </Field>
        </div>
      </Modal>
      <ConfirmModal open={confirmDel} onClose={() => setConfirmDel(false)} onConfirm={del} title="Delete this item?" body="Its history goes with it. Goal contributions you already made stay." confirmLabel="Delete" danger loading={busy} />
    </>
  );
}
void addDaysISO;
