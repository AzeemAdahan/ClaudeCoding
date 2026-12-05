import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useApi } from '../lib/hooks';
import { fmtDate, money } from '../lib/format';
import { useGrow } from '../lib/motion';
import type { WeekRecap as Recap } from '../lib/types';
import { cx } from './ui';

const DAYS = 'MTWTFSS';

/** One plain paragraph about the week, built from the numbers. */
function story(r: Recap): { head: string; line: string; good: boolean | null } {
  const now = r.offset === 0;
  const head = r.spent === 0 ? (now ? 'Nothing spent yet this week.' : 'A quiet week. Nothing spent.') : now ? `You've spent ${money(r.spent, { whole: true })} so far.` : `You spent ${money(r.spent, { whole: true })}.`;
  if (r.prev_spent <= 0 && r.spent <= 0) return { head, line: '', good: null };
  const diff = r.spent - r.prev_spent;
  const same = now && r.elapsed < 7 ? 'the same days last week' : 'the week before';
  if (Math.abs(diff) < 100) return { head, line: `About the same as ${same}.`, good: null };
  return { head, line: `${money(Math.abs(diff), { whole: true })} ${diff < 0 ? 'less' : 'more'} than ${same}.`, good: diff < 0 };
}

export function WeekRecap() {
  const [offset, setOffset] = useState(0);
  const nav = useNavigate();
  const { data: r } = useApi<Recap>('/transactions/recap', { offset });
  const grow = useGrow(offset + (r?.spent ?? 0));
  if (!r || (offset === 0 && r.spent === 0 && r.prev_total === 0)) return null;
  const s = story(r);
  const max = Math.max(1, ...r.week.map((d) => d.spent));
  const t = r.top[0];
  const change = t ? t.amount - t.prev : 0;

  return (
    <section className="rounded-[22px] bg-surface border border-line shadow-card p-5 anim-up">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.12em] text-subtle">{r.offset === 0 ? 'THIS WEEK' : 'LAST WEEK'}</p>
          <p className="text-[12px] text-muted mt-0.5">{fmtDate(r.start)} to {fmtDate(r.end)}</p>
        </div>
        <div className="inline-flex rounded-full bg-surface-2 p-0.5" role="tablist" aria-label="Week">
          {([[0, 'This week'], [-1, 'Last week']] as const).map(([o, l]) => <button key={o} role="tab" aria-selected={offset === o} onClick={() => setOffset(o)} className={cx('h-7 px-3 rounded-full text-[12px] font-semibold transition-all', offset === o ? 'bg-surface shadow-card text-ink' : 'text-muted')}>{l}</button>)}
        </div>
      </div>

      <p className="text-[24px] leading-tight font-semibold tracking-tight mt-3">{s.head}</p>
      {s.line && <p className={cx('text-[15px] mt-1', s.good === true ? 'text-pos font-medium' : s.good === false ? 'text-neg font-medium' : 'text-muted')}>{s.line}</p>}

      <div className="grid grid-cols-7 gap-2 mt-4">
        {r.week.map((d, i) => {
          const top = r.busiest?.date === d.date;
          return (
            <button key={d.date} onClick={() => nav(`/calendar?d=${d.date}`)} className="flex flex-col items-center" aria-label={`${fmtDate(d.date, { weekday: true })}: ${money(d.spent)}`}>
              <span className="text-[10px] num text-muted h-3.5">{d.spent >= 100000 ? `$${(d.spent / 100000).toFixed(1).replace('.0', '')}k` : d.spent > 0 ? `$${Math.round(d.spent / 100)}` : ''}</span>
              <span className="h-16 w-full flex items-end">
                <span className="block w-full rounded-t-lg transition-[height] duration-[800ms] ease-out" style={{ height: grow ? `${d.future ? 0 : Math.max(d.spent > 0 ? 6 : 0, (d.spent / max) * 100)}%` : '0%', minHeight: 3, transitionDelay: `${i * 50}ms`, background: d.future ? 'transparent' : top ? 'var(--brand)' : d.spent === 0 ? 'var(--surface-2)' : 'color-mix(in srgb, var(--brand) 35%, transparent)', border: d.future ? '1.5px dashed var(--line)' : undefined }} />
              </span>
              <span className={cx('text-[11.5px] font-semibold mt-1.5', top ? 'text-brand' : 'text-muted')}>{DAYS[i]}</span>
            </button>
          );
        })}
      </div>

      <ul className="mt-4 space-y-2 text-[14px]">
        {t && <li className="flex gap-2"><span className="size-2 rounded-full mt-[7px] shrink-0" style={{ background: t.color }} /><span><b className="font-semibold">{t.name}</b> led at <span className="num">{money(t.amount, { whole: true })}</span>{t.prev > 0 && Math.abs(change) >= 500 ? <span className="text-muted">, {change > 0 ? 'up' : 'down'} <span className="num">{money(Math.abs(change), { whole: true })}</span> from last week</span> : null}.</span></li>}
        {r.busiest && r.spent > 0 && <li className="flex gap-2"><span className="size-2 rounded-full mt-[7px] shrink-0 bg-brand" /><span>{new Date(`${r.busiest.date}T00:00`).toLocaleDateString('en-US', { weekday: 'long' })} was the big day at <span className="num">{money(r.busiest.spent, { whole: true })}</span>.</span></li>}
        {r.free_days > 0 && <li className="flex gap-2"><span className="size-2 rounded-full mt-[7px] shrink-0 bg-pos" /><span>{r.free_days} no-spend {r.free_days === 1 ? 'day' : 'days'}. Nice.</span></li>}
        {r.projected != null && <li className="flex gap-2"><span className="size-2 rounded-full mt-[7px] shrink-0 bg-warn" /><span>At this pace the week lands near <span className="num font-semibold">{money(r.projected, { whole: true })}</span>.</span></li>}
      </ul>

      <Link to={`/calendar?d=${r.through}`} className="press mt-4 pt-3 border-t border-line flex items-center justify-between text-[14px] font-semibold text-brand">Open the calendar<ChevronRight size={17} /></Link>
    </section>
  );
}
