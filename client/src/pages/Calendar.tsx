import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarSearch, ChevronLeft, ChevronRight, NotebookPen, Paperclip, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { addDaysISO, fmtD, fmtDate, money, pct, relDay, todayISO } from '../lib/format';
import { Icon } from '../lib/icons';
import { useGrow, useSwipe } from '../lib/motion';
import { CountUp } from '../components/CountUp';
import { openQuickAdd, setQuickAddDate, useShowIncome } from '../lib/store';
import type { CalendarMonth, Tx } from '../lib/types';
import { Button, Card, Field, Input, Modal, Skeleton, Textarea, cx } from '../components/ui';
import { SwipeRow, useTxSwipe } from '../components/SwipeRow';
import { ViewSwitch } from '../components/ViewSwitch';
import { TxDrawer } from './Transactions';

const pad = (n: number) => String(n).padStart(2, '0');
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const daysIn = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
const wholeMoney = (n: number) => money(n, { whole: true });
const fullMoney = (n: number) => money(n);
const monthName = (m: string, long = true) => { const [y, mo] = m.split('-').map(Number); return fmtD(new Date(y, mo - 1, 1), long ? { month: 'long' } : { month: 'short' }); };
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const compact = (c: number) => { const d = Math.round(c / 100); return d >= 1000 ? `$${(d / 1000).toFixed(d >= 10000 ? 0 : 1).replace('.0', '')}k` : `$${d}`; };

export function Calendar() {
  const [sp, setSp] = useSearchParams();
  const qc = useQueryClient();
  const showIncome = useShowIncome();
  const now = todayISO();
  const [sel, setSel] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(sp.get('d') ?? '') ? sp.get('d')! : now));
  const [dir, setDir] = useState<1 | -1>(1);
  const [jump, setJump] = useState(false);
  const [open, setOpen] = useState<Tx | null>(null);
  const [cat, setCat] = useState<number | null>(null);
  // The + button anywhere in the app starts on the day you are looking at.
  useEffect(() => { setQuickAddDate(sel); return () => setQuickAddDate(null); }, [sel]);
  const month = sel.slice(0, 7);
  const swipeTx = useTxSwipe((t) => setOpen(t));
  const gridRef = useRef<HTMLDivElement>(null);

  const go = (d: string, to?: 1 | -1) => { setDir(to ?? (d > sel ? 1 : -1)); setSel(d); setSp({ d }, { replace: true }); };
  const goMonth = (m: string) => go(m === now.slice(0, 7) ? now : `${m}-${pad(Math.min(Number(sel.slice(8)), daysIn(m)))}`, m > month ? 1 : -1);

  const params = { month, income: showIncome ? 1 : 0 };
  const { data, isFetching } = useApi<CalendarMonth>('/transactions/calendar', params);
  const m = data?.month === month ? data : undefined;
  const day = useApi<{ items: Tx[] }>('/transactions', { from: sel, to: sel, limit: 200, sort: 'amount', dir: 'asc', ...(showIncome ? {} : { no_income: 1 }) });
  const dayAll = day.data?.items.filter((t) => t.date === sel);

  // Warm the neighbouring months so a swipe lands on real numbers instead of a spinner.
  useEffect(() => {
    for (const n of [-1, 1]) { const p = { month: shiftMonth(month, n), income: showIncome ? 1 : 0 }; qc.prefetchQuery({ queryKey: ['/transactions/calendar', p], queryFn: () => api.get('/transactions/calendar' + qs(p)), staleTime: 30_000 }); }
  }, [month, showIncome, qc]);

  const swipeMonth = useSwipe(() => goMonth(shiftMonth(month, 1)), () => goMonth(shiftMonth(month, -1)));
  const swipeDay = useSwipe(() => go(addDaysISO(sel, 1), 1), () => go(addDaysISO(sel, -1), -1));

  useEffect(() => { setCat(null); }, [month]);
  const focus = m && cat != null ? catItems(m)[cat] ?? null : null;
  const focusIds = useMemo(() => new Set(focus?.keys ?? []), [focus]);
  // While a category is picked, every day shows only what went to that category.
  const byDate = useMemo(() => {
    if (!m) return new Map<string, CalendarMonth['days'][number]>();
    if (!focus) return new Map(m.days.map((d) => [d.date, d]));
    const sum = new Map<string, number>();
    for (const k of focus.keys) for (const [date, v] of Object.entries(m.by_category?.[k] ?? {})) sum.set(date, (sum.get(date) ?? 0) + v);
    return new Map([...sum].map(([date, spent]) => [date, { date, spent, income: 0, count: 0 }]));
  }, [m, focus]);
  const tint = focus ? focus.color : 'var(--brand)';
  const billsByDate = useMemo(() => { const b = new Map<string, CalendarMonth['bills']>(); for (const x of m?.bills ?? []) b.set(x.date, [...(b.get(x.date) ?? []), x]); return b; }, [m]);
  const notes = useMemo(() => new Map((m?.notes ?? []).map((n) => [n.date, n.note])), [m]);
  const maxDay = Math.max(1, ...[...byDate.values()].map((d) => d.spent));
  const lead = (new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).getDay() + 6) % 7;
  const n = daysIn(month);
  const complete = m ? m.to <= now : false;

  const dayItems = dayAll && focus ? dayAll.filter((t) => focusIds.has(String(t.category_id ?? 'none'))) : dayAll;
  const hiddenToday = dayAll && dayItems ? dayAll.length - dayItems.length : 0;
  const dayData = byDate.get(sel);
  const dayBills = billsByDate.get(sel) ?? [];

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-4">
      <div className="flex items-center justify-between gap-3 pt-1">
        <ViewSwitch current="calendar" />
        <Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => openQuickAdd()}>Add</Button>
      </div>

      {/* Month header */}
      <div className="flex items-center justify-between">
        <button onClick={() => goMonth(shiftMonth(month, -1))} className="press size-11 rounded-full bg-surface border border-line grid place-items-center text-muted" aria-label="Previous month"><ChevronLeft size={20} /></button>
        <button onClick={() => setJump(true)} className="press flex flex-col items-center px-3 py-1 rounded-2xl" aria-label="Pick a month or date">
          <span className="text-[11px] font-semibold tracking-[0.14em] text-subtle">{month.slice(0, 4)}</span>
          <span className="text-[26px] leading-none font-semibold tracking-tight inline-flex items-center gap-1.5">{monthName(month)}<CalendarSearch size={16} className="text-brand mt-1" /></span>
        </button>
        <button onClick={() => goMonth(shiftMonth(month, 1))} className="press size-11 rounded-full bg-surface border border-line grid place-items-center text-muted" aria-label="Next month"><ChevronRight size={20} /></button>
      </div>

      {/* Month total */}
      <Card className="!p-5 anim-up">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.12em] text-subtle">{complete ? 'SPENT IN' : 'SPENT SO FAR IN'} {monthName(month).toUpperCase()}</p>
            <p className="text-[40px] leading-none font-semibold tracking-tight num mt-2"><CountUp value={m?.spent ?? 0} format={wholeMoney} ms={700} /></p>
          </div>
          {m && m.prev_spent > 0 && <Compare spent={m.spent} prev={m.prev_spent} complete={complete} prevMonth={monthName(shiftMonth(month, -1), false)} />}
        </div>
        {m && <p className="text-[13px] text-muted mt-3 num">{money(m.avg_day, { whole: true })} a day · {m.count} {m.count === 1 ? 'purchase' : 'purchases'}{showIncome && m.income > 0 ? ` · ${money(m.income, { whole: true })} in` : ''}</p>}
        {m && m.prev_spent > 0 && !complete && <Bar value={m.spent / m.prev_spent} className="mt-3" label={`${pct(m.spent / m.prev_spent)} of ${monthName(shiftMonth(month, -1), false)}'s total`} />}
      </Card>

      {/* Calendar grid */}
      <div ref={gridRef} className="scroll-mt-20">
      <Card className="!p-3 sm:!p-4 select-none" {...swipeMonth}>
        {focus && (
          <div className="flex items-center gap-2.5 px-1.5 pb-3 mb-1 border-b border-line anim-up">
            <span className="size-7 rounded-full grid place-items-center text-white shrink-0" style={{ background: focus.color }}><Icon name={focus.icon} size={13} /></span>
            <p className="flex-1 min-w-0 text-[14px] truncate"><b className="font-semibold">{focus.name}</b> <span className="text-muted num">· {money(focus.amount, { whole: true })} this month</span></p>
            <button onClick={() => setCat(null)} className="press h-8 px-3 rounded-full bg-surface-2 text-[13px] font-medium inline-flex items-center gap-1" aria-label="Show all categories"><X size={13} />All</button>
          </div>
        )}
        <div className="grid grid-cols-7 text-center mb-1.5">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="text-[11px] font-semibold text-subtle py-1">{d}</span>)}</div>
        <div key={month} className={cx('grid grid-cols-7 gap-1', dir > 0 ? 'slide-next' : 'slide-prev', !m && 'opacity-60')}>
          {Array.from({ length: lead }).map((_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: n }, (_, i) => {
            const date = `${month}-${pad(i + 1)}`;
            const d = byDate.get(date), bill = billsByDate.get(date), hasNote = notes.has(date);
            const isSel = date === sel, isToday = date === now;
            const ratio = d ? Math.sqrt(d.spent / maxDay) : 0;
            return (
              <button key={date} onClick={() => go(date)} aria-label={`${fmtDate(date, { weekday: true })}${d ? `, spent ${money(d.spent)}` : ''}`} aria-pressed={isSel}
                className={cx('press relative h-[56px] rounded-2xl flex flex-col items-center justify-center transition-colors', isSel ? 'bg-pill text-on-pill shadow-md' : isToday && 'ring-2 ring-brand/60')}
                style={!isSel && d && d.spent > 0 ? { background: `color-mix(in srgb, ${tint} ${10 + ratio * 38}%, transparent)` } : isSel && focus ? { background: focus.color, color: '#fff' } : undefined}>
                {hasNote && <i className={cx('absolute top-1.5 right-2 size-1.5 rounded-full', isSel ? 'bg-current' : 'bg-warn')} aria-label="Has a note" />}
                <span className={cx('text-[15px] font-semibold leading-none', !isSel && isToday && 'text-brand')}>{i + 1}</span>
                <span className={cx('text-[9.5px] num leading-none mt-1.5 h-2.5 inline-flex items-center', isSel ? 'opacity-80' : 'text-muted')}>
                  {d && d.spent > 0 ? compact(d.spent) : bill ? <i className={cx('size-1.5 rounded-full border', isSel ? 'border-current' : 'border-subtle')} /> : ''}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-subtle text-center mt-2.5">{focus ? `Days shaded by ${focus.name} only. Tap All to see everything.` : 'Swipe to change month. Tap a day to see it. Tap a category below to focus on it.'}</p>
      </Card>
      </div>

      {/* The selected day */}
      <div key={sel} className={cx(dir > 0 ? 'slide-next' : 'slide-prev')} {...swipeDay}>
        <Card pad={false}>
          <div className="px-5 pt-5 pb-4 flex items-center gap-4">
            <span className="size-14 rounded-full bg-brand-soft text-brand grid place-items-center text-[22px] font-semibold num shrink-0">{Number(sel.slice(8))}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[26px] leading-tight font-semibold tracking-tight">{fmtD(sel, { weekday: 'long' })}</p>
              <p className="text-[13px] text-muted">{fmtDate(sel, { year: true })}{relDay(sel) === 'Today' || relDay(sel) === 'Yesterday' || relDay(sel) === 'Tomorrow' ? ` · ${relDay(sel)}` : ''}</p>
            </div>
            <div className="flex gap-1.5">
              <button onClick={() => go(addDaysISO(sel, -1), -1)} className="press size-10 rounded-full bg-surface-2 grid place-items-center text-muted" aria-label="Previous day"><ChevronLeft size={19} /></button>
              <button onClick={() => go(addDaysISO(sel, 1), 1)} className="press size-10 rounded-full bg-surface-2 grid place-items-center text-muted" aria-label="Next day"><ChevronRight size={19} /></button>
            </div>
          </div>

          <div className="px-5 pb-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.12em] text-subtle">{sel > now ? 'PLANNED' : focus ? `SPENT ON ${focus.name.toUpperCase()}` : 'SPENT'}</p>
              <p className="text-[32px] leading-none font-semibold tracking-tight num mt-1.5">{sel > now ? money(dayBills.filter((b) => b.amount < 0).reduce((s, b) => s - b.amount, 0), { whole: true }) : <CountUp value={dayData?.spent ?? 0} format={fullMoney} ms={450} />}</p>
            </div>
            {m && !focus && m.avg_day > 0 && dayData && dayData.spent > 0 && <DayVsAverage day={dayData.spent} avg={m.avg_day} />}
          </div>

          <DayNote key={sel} date={sel} note={notes.get(sel) ?? ''} />

          <div className="border-t border-line">
            {dayBills.map((b, i) => (
              <div key={`b${i}`} className="flex items-center gap-3.5 px-5 py-3 border-b border-line last:border-b-0">
                <span className="size-10 rounded-full border-2 border-dashed border-line grid place-items-center text-subtle shrink-0"><Icon name="repeat" size={16} /></span>
                <div className="min-w-0 flex-1"><p className="font-medium text-[15px] truncate">{b.name}</p><p className="text-[13px] text-muted">Due {b.kind === 'income' ? 'to arrive' : 'today'}</p></div>
                <span className={cx('num font-semibold', b.amount > 0 && 'text-pos')}>{money(b.amount, { sign: true })}</span>
              </div>
            ))}
            {!dayItems && day.isLoading ? <div className="p-5 space-y-3"><Skeleton className="h-11" /><Skeleton className="h-11" /></div> : (dayItems ?? []).map((t) => (
              <SwipeRow key={t.id} className="border-b border-line last:border-b-0" {...swipeTx.props(t)}>
              <button onClick={() => setOpen(t)} className="press w-full flex items-center gap-3.5 px-5 py-3 text-left">
                <span className="size-10 rounded-full grid place-items-center text-white shrink-0" style={{ background: t.category_color ?? 'var(--subtle)' }}><Icon name={t.category_icon ?? 'circle-help'} size={17} /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-[15px] truncate">{t.merchant}{t.needs_review ? <i className="ml-2 inline-block size-1.5 rounded-full bg-warn align-middle" aria-label="Needs review" /> : null}</p>
                  <p className="text-[13px] text-muted truncate">{t.category_name ?? 'Uncategorized'} · {t.account_name}{(t.receipts ?? 0) > 0 && <Paperclip size={11} className="inline ml-1.5 -mt-0.5" />}</p>
                </div>
                <span className={cx('num font-semibold', t.amount > 0 && 'text-pos')}>{money(t.amount, { sign: true })}</span>
              </button>
              </SwipeRow>
            ))}
            {focus && hiddenToday > 0 && <button onClick={() => setCat(null)} className="press w-full px-5 py-3 text-[13px] text-muted text-left border-b border-line last:border-b-0">{hiddenToday} more {hiddenToday === 1 ? 'purchase' : 'purchases'} in other categories. <span className="text-brand font-medium">Show all</span></button>}
            {dayItems && dayItems.length === 0 && dayBills.length === 0 && !(focus && hiddenToday > 0) && (
              <div className="px-5 py-9 text-center">
                <span className="size-11 rounded-full bg-brand-soft text-brand inline-grid place-items-center"><Sparkles size={19} /></span>
                <p className="font-semibold mt-3">{sel > now ? 'Nothing planned' : 'No spending this day'}</p>
                <p className="text-[13px] text-muted mt-0.5">{sel > now ? 'No bills are due. Anything you add will show up here.' : 'A free day. Swipe to see the next one.'}</p>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Where it went */}
      {m && m.categories.length > 0 && <Breakdown m={m} active={cat} onPick={(i) => { setCat(i); if (i != null) setTimeout(() => gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250); }} />}

      {/* Day by day */}
      {m && m.count > 0 && <DayBars m={m} sel={sel} now={now} month={month} n={n} onPick={(d) => go(d)} />}

      {/* Weekday pattern */}
      {m && m.count > 0 && <Weekdays m={m} />}

      {/* Highlights */}
      {m && (m.biggest_day || m.biggest) && (
        <div className="grid grid-cols-2 gap-3">
          {m.biggest_day && <button onClick={() => go(m.biggest_day!.date)} className="press text-left rounded-[22px] bg-surface border border-line shadow-card p-4"><p className="text-[12px] text-muted font-medium">Priciest day</p><p className="text-lg font-semibold num mt-1">{money(m.biggest_day.spent, { whole: true })}</p><p className="text-[12px] text-subtle">{fmtDate(m.biggest_day.date, { weekday: true })}</p></button>}
          {m.biggest && <button onClick={() => go(m.biggest!.date)} className="press text-left rounded-[22px] bg-surface border border-line shadow-card p-4"><p className="text-[12px] text-muted font-medium">Biggest purchase</p><p className="text-lg font-semibold num mt-1">{money(m.biggest.amount, { whole: true })}</p><p className="text-[12px] text-subtle truncate">{m.biggest.merchant}</p></button>}
        </div>
      )}
      {m && m.notes.length > 0 && (
        <Card pad={false}>
          <div className="px-5 pt-5 pb-2 flex items-center gap-2"><NotebookPen size={17} className="text-warn" /><h2 className="text-[17px] font-semibold">Notes this month</h2></div>
          <div className="divide-y divide-line">
            {m.notes.map((x) => (
              <button key={x.date} onClick={() => go(x.date)} className="press w-full text-left flex gap-3.5 px-5 py-3">
                <span className="w-12 shrink-0 text-[13px] font-semibold text-muted num pt-px">{fmtDate(x.date)}</span>
                <span className="text-[14.5px] leading-snug">{x.note}</span>
              </button>
            ))}
          </div>
        </Card>
      )}
      {isFetching && !m && <Skeleton className="h-40" />}

      <TxDrawer tx={open} onClose={() => setOpen(null)} />
      {swipeTx.modals}
      <Jump open={jump} onClose={() => setJump(false)} month={month} sel={sel} onMonth={(x) => { goMonth(x); setJump(false); }} onDate={(d) => { go(d); setJump(false); }} />
    </div>
  );
}

/* ------------------------------------------------------------------ a note for the day */
const NOTE_IDEAS = ['Birthday', 'Date night', 'Payday', 'Trip', 'Big grocery run', 'One-off'];
function DayNote({ date, note }: { date: string; note: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note);
  useEffect(() => { setText(note); }, [note]);
  const save = useAction(() => api.put(`/day-notes/${date}`, { note: text }), { success: text.trim() ? 'Note saved' : 'Note removed', onSuccess: () => setEditing(false) });
  if (editing) {
    return (
      <div className="px-5 pb-4 anim-fade">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} autoFocus placeholder="What was this day about?" aria-label="Note for this day" />
        <div className="flex flex-wrap gap-1.5 mt-2">{NOTE_IDEAS.map((i) => <button key={i} type="button" onClick={() => setText((t) => (t.trim() ? `${t.trim()}, ${i.toLowerCase()}` : i))} className="press h-7 rounded-full px-3 text-[12px] font-medium bg-surface-2 text-muted">{i}</button>)}</div>
        <div className="flex gap-2 mt-3"><Button variant="primary" size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save note</Button><Button size="sm" onClick={() => { setText(note); setEditing(false); }}>Cancel</Button>{note && <Button size="sm" variant="ghost" className="ml-auto text-neg" onClick={() => { setText(''); setTimeout(() => save.mutate(), 0); }}>Remove</Button>}</div>
      </div>
    );
  }
  if (note) {
    return (
      <button onClick={() => setEditing(true)} className="press mx-5 mb-4 w-[calc(100%-2.5rem)] text-left rounded-2xl bg-warn-soft px-4 py-3 flex items-start gap-3">
        <NotebookPen size={16} className="text-warn mt-0.5 shrink-0" /><span className="flex-1 text-[14.5px] leading-snug">{note}</span><Pencil size={13} className="text-subtle mt-1 shrink-0" />
      </button>
    );
  }
  return <button onClick={() => setEditing(true)} className="press mx-5 mb-4 h-9 rounded-full px-3.5 text-[13px] font-medium text-muted bg-surface-2 inline-flex items-center gap-1.5"><NotebookPen size={14} />Add a note</button>;
}

/* ------------------------------------------------------------------ small pieces */
function Compare({ spent, prev, complete, prevMonth }: { spent: number; prev: number; complete: boolean; prevMonth: string }) {
  if (!complete) return <div className="text-right"><p className="text-[12px] text-muted">{prevMonth} total</p><p className="text-sm font-semibold num">{money(prev, { whole: true })}</p></div>;
  const d = (spent - prev) / prev, less = d <= 0;
  return <div className={cx('rounded-full px-3 h-8 inline-flex items-center text-[13px] font-semibold num', less ? 'bg-pos-soft text-pos' : 'bg-neg-soft text-neg')} title={`vs ${prevMonth}`}>{less ? '▼' : '▲'} {pct(Math.abs(d))} vs {prevMonth}</div>;
}

function Bar({ value, label, className }: { value: number; label?: string; className?: string }) {
  const on = useGrow(value);
  return (
    <div className={className}>
      <div className="h-2 rounded-full bg-surface-2 overflow-hidden"><div className={cx('h-full rounded-full transition-[width] duration-[900ms] ease-out', value > 1 ? 'bg-neg' : 'bg-brand')} style={{ width: on ? `${Math.min(1, value) * 100}%` : '0%' }} /></div>
      {label && <p className="text-[12px] text-muted mt-1.5">{label}</p>}
    </div>
  );
}

function DayVsAverage({ day, avg }: { day: number; avg: number }) {
  const r = day / avg;
  return <p className={cx('text-[13px] font-medium rounded-full px-3 h-8 inline-flex items-center whitespace-nowrap num', r > 1.25 ? 'bg-warn-soft text-warn' : 'bg-surface-2 text-muted')}>{r >= 1.1 ? `${r.toFixed(1)}× average day` : r <= 0.9 ? 'Under average' : 'About average'}</p>;
}

/* ------------------------------------------------------------------ donut and category rows */
/** The donut's slices: the top six categories, then everything else together. `keys` are the by_category keys each slice covers. */
function catItems(m: CalendarMonth) {
  const key = (id: number | null) => String(id ?? 'none');
  const top = m.categories.slice(0, 6).map((c) => ({ ...c, keys: [key(c.category_id)] }));
  const rest = m.categories.slice(6);
  return rest.length ? [...top, { category_id: -1, name: 'Everything else', color: '#8b95a7', icon: 'ellipsis', amount: rest.reduce((s, c) => s + c.amount, 0), count: rest.reduce((s, c) => s + c.count, 0), pct: rest.reduce((s, c) => s + c.pct, 0), keys: rest.map((c) => key(c.category_id)) }] : top;
}

function Breakdown({ m, active, onPick }: { m: CalendarMonth; active: number | null; onPick: (i: number | null) => void }) {
  const items = catItems(m);
  const grow = useGrow(m.month + items.length + m.spent);
  const R = 62, C = 2 * Math.PI * R;
  let acc = 0;
  const cur = active != null ? items[active] : null;
  const total = cur ? cur.amount : items.reduce((s, c) => s + c.amount, 0);
  return (
    <Card className="anim-up">
      <h2 className="text-[17px] font-semibold">Where it went</h2>
      <div className="relative mx-auto size-52 my-3">
        <svg viewBox="0 0 160 160" className="size-full -rotate-90" role="img" aria-label="Spending by category">
          <circle cx="80" cy="80" r={R} fill="none" stroke="var(--surface-2)" strokeWidth="18" />
          {items.map((it, i) => {
            const len = C * it.pct, gap = items.length > 1 ? 2.5 : 0, off = acc; acc += len;
            return <circle key={it.name} cx="80" cy="80" r={R} fill="none" stroke={it.color} strokeWidth={active === i ? 23 : 18} strokeDasharray={`${grow ? Math.max(0, len - gap) : 0} ${C}`} strokeDashoffset={-off}
              style={{ transition: `stroke-dasharray .95s cubic-bezier(.2,.7,.2,1) ${i * 0.07}s, stroke-width .2s, opacity .2s`, opacity: active == null || active === i ? 1 : 0.25, cursor: 'pointer' }} onClick={() => onPick(active === i ? null : i)} />;
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center pointer-events-none text-center px-10">
          <div>
            <p className="text-[12px] text-muted font-medium truncate max-w-[7rem]">{cur ? cur.name : 'Total'}</p>
            <p className="text-[26px] leading-tight font-semibold tracking-tight num"><CountUp value={total} format={wholeMoney} ms={450} /></p>
            {cur && <p className="text-[12px] text-subtle num">{pct(cur.pct)}</p>}
          </div>
        </div>
      </div>
      <ul className="divide-y divide-line -mx-1">
        {items.map((it, i) => <CatRow key={it.name} it={it} i={i} on={grow} dim={active != null && active !== i} onClick={() => onPick(active === i ? null : i)} />)}
      </ul>
    </Card>
  );
}

function CatRow({ it, i, on, dim, onClick }: { it: CalendarMonth['categories'][number]; i: number; on: boolean; dim: boolean; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className={cx('press w-full flex items-center gap-3.5 px-1 py-3 text-left transition-opacity', dim && 'opacity-40')}>
        <span className="size-10 rounded-full grid place-items-center text-white shrink-0" style={{ background: it.color }}><Icon name={it.icon} size={17} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3"><span className="font-medium text-[15px] truncate">{it.name}</span><span className="num font-semibold">{money(it.amount)}</span></div>
          <div className="h-1.5 rounded-full bg-surface-2 mt-2 overflow-hidden"><div className="h-full rounded-full transition-[width] duration-[900ms] ease-out" style={{ width: on ? `${Math.max(2, it.pct * 100)}%` : '0%', background: it.color, transitionDelay: `${i * 60}ms` }} /></div>
          <p className="text-[12px] text-subtle mt-1 num">{pct(it.pct)} · {it.count} {it.count === 1 ? 'purchase' : 'purchases'}</p>
        </div>
      </button>
    </li>
  );
}

/* ------------------------------------------------------------------ bars */
function DayBars({ m, sel, now, month, n, onPick }: { m: CalendarMonth; sel: string; now: string; month: string; n: number; onPick: (d: string) => void }) {
  const grow = useGrow(month + m.spent);
  const by = new Map(m.days.map((d) => [d.date, d.spent]));
  const max = Math.max(1, m.avg_day * 1.15, ...m.days.map((d) => d.spent));
  const labels = new Set([1, 8, 15, 22, n]);
  return (
    <Card className="anim-up">
      <div className="flex items-baseline justify-between"><h2 className="text-[17px] font-semibold">Day by day</h2><span className="text-[12px] text-muted">Tap a bar</span></div>
      <div className="relative mt-4 h-32">
        <div className="absolute inset-x-0 border-t border-dashed border-subtle/60 z-[1] pointer-events-none" style={{ bottom: `${(m.avg_day / max) * 100}%` }}><span className="absolute right-0 -top-5 text-[10.5px] text-muted bg-surface pl-1 num">avg {compact(m.avg_day)}</span></div>
        <div className="absolute inset-0 flex items-end gap-[3px]">
          {Array.from({ length: n }, (_, i) => {
            const date = `${month}-${pad(i + 1)}`, v = by.get(date) ?? 0, future = date > now, on = date === sel;
            return (
              <button key={date} onClick={() => onPick(date)} aria-label={`${fmtDate(date)}: ${money(v)}`} className="flex-1 h-full flex items-end group">
                <span className="block w-full rounded-t-[5px] transition-[height,background-color] duration-[700ms] ease-out"
                  style={{ height: grow ? `${future ? 0 : Math.max(v > 0 ? 3 : 0, (v / max) * 100)}%` : '0%', minHeight: future || v === 0 ? 2 : undefined, transitionDelay: `${i * 14}ms`,
                    background: on ? 'var(--brand)' : v === 0 ? 'var(--surface-2)' : 'color-mix(in srgb, var(--brand) 38%, transparent)' }} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex gap-[3px] mt-1.5">{Array.from({ length: n }, (_, i) => <span key={i} className="flex-1 text-center text-[10px] text-subtle num">{labels.has(i + 1) ? i + 1 : ''}</span>)}</div>
    </Card>
  );
}

function Weekdays({ m }: { m: CalendarMonth }) {
  const grow = useGrow(m.month + m.spent);
  const max = Math.max(1, ...m.weekdays.map((w) => w.avg));
  const top = m.weekdays.reduce((a, b) => (b.avg > a.avg ? b : a));
  if (top.avg === 0) return null;
  return (
    <Card className="anim-up">
      <h2 className="text-[17px] font-semibold">Your week</h2>
      <p className="text-[13px] text-muted mt-0.5">{WEEK[top.dow]}s cost you the most, about <b className="text-ink num">{money(top.avg, { whole: true })}</b> on average.</p>
      <div className="grid grid-cols-7 gap-2 mt-4">
        {m.weekdays.map((w, i) => (
          <div key={w.dow} className="flex flex-col items-center">
            <span className="text-[10.5px] num text-muted h-4">{w.avg > 0 ? compact(w.avg) : ''}</span>
            <div className="h-24 w-full flex items-end"><span className="block w-full rounded-t-xl transition-[height] duration-[800ms] ease-out" style={{ height: grow ? `${Math.max(w.avg > 0 ? 4 : 0, (w.avg / max) * 100)}%` : '0%', minHeight: 3, transitionDelay: `${i * 60}ms`, background: w.dow === top.dow ? 'var(--brand)' : 'color-mix(in srgb, var(--brand) 32%, transparent)' }} /></div>
            <span className={cx('text-[12px] font-semibold mt-1.5', w.dow === top.dow ? 'text-brand' : 'text-muted')}>{'MTWTFSS'[w.dow]}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ jump to a month or date */
function Jump({ open, onClose, month, sel, onMonth, onDate }: { open: boolean; onClose: () => void; month: string; sel: string; onMonth: (m: string) => void; onDate: (d: string) => void }) {
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  useEffect(() => { if (open) setYear(Number(month.slice(0, 4))); }, [open, month]);
  const now = todayISO();
  return (
    <Modal open={open} onClose={onClose} title="Go to" size="sm" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={() => onDate(now)}>Today</Button></>}>
      <div className="space-y-5">
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <button onClick={() => setYear(year - 1)} className="press size-9 rounded-full bg-surface-2 grid place-items-center text-muted" aria-label="Previous year"><ChevronLeft size={17} /></button>
            <span className="font-semibold num text-lg">{year}</span>
            <button onClick={() => setYear(year + 1)} className="press size-9 rounded-full bg-surface-2 grid place-items-center text-muted" aria-label="Next year"><ChevronRight size={17} /></button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 12 }, (_, i) => {
              const mm = `${year}-${pad(i + 1)}`, on = mm === month, cur = mm === now.slice(0, 7);
              return <button key={mm} onClick={() => onMonth(mm)} className={cx('press h-11 rounded-2xl text-sm font-semibold', on ? 'bg-pill text-on-pill' : 'bg-surface-2', !on && cur && 'text-brand')}>{monthName(mm, false)}</button>;
            })}
          </div>
        </div>
        <Field label="Or jump to a date" hint="Pick any day, like December 4.">
          <Input type="date" value={sel} onChange={(e) => e.target.value && onDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
